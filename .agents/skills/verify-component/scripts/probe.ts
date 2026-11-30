#!/usr/bin/env node
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { viewports } from "../../../../e2e/support/viewports.ts";
import { runBrowser } from "./browser.ts";
import { listCases } from "./cases.ts";
import {
  browserFile,
  caseSegments,
  commandArgs,
  errorMessage,
  failCli,
  getInstance,
  integer,
  openCase,
  outputPath,
  readJson,
  required,
  sameProcess,
  startRun,
  writeJson,
} from "./common.ts";
import type { BrowserRecord, Instance } from "./common.ts";
import { logHealth } from "./probe-log.ts";
import type { Gesture } from "./probe-log.ts";
import type { Check } from "./probe-page.ts";
import { reconcileRoots, rootCheck } from "./probe-roots.ts";
import { withMcp } from "./mcp.ts";

type Viewport = (typeof viewports)[number];

interface ProbeResult {
  caseId: string;
  probe: string;
  viewport: string;
  checks: Check[];
}

interface Run {
  runDir: string;
  failure?: string | undefined;
}

interface Context {
  instance: Instance;
  caseId: string;
  gesture: Gesture | undefined;
  run?: Run;
}

interface Probe {
  flags?: string[];
  matrix?: boolean;
  run(context: Context, run: Run): Promise<Check[]>;
}

const options = {
  "all-cases": { type: "boolean" },
  component: { type: "string", multiple: true },
  viewport: { type: "string" },
  gesture: { type: "boolean" },
  role: { type: "string" },
  name: { type: "string" },
  axis: { type: "string" },
  distance: { type: "string" },
  "max-messages": { type: "string" },
} as const;

const gestureFlags = ["gesture", "role", "name", "axis", "distance", "max-messages"];

const defaultMaxMessages = 10;

async function open(context: Context, viewport: Viewport): Promise<Run> {
  const previous = readJson<BrowserRecord>(browserFile)?.runDir;
  let failure: string | undefined;

  try {
    await runBrowser(["open", context.caseId, "--bare", "--viewport", viewport.name]);
  } catch (error) {
    failure = errorMessage(error);
  }

  const record = readJson<BrowserRecord>(browserFile);

  if (
    !record?.runDir ||
    record.runDir === previous ||
    !sameProcess(record.instance, context.instance)
  ) {
    throw new Error(failure ?? "Browser did not create a new run directory");
  }

  return { runDir: record.runDir, failure };
}

async function inspect<T>(probe: string): Promise<T> {
  return JSON.parse(required(await runBrowser(["inspect-probe", probe]), "browser probe result"));
}

const probes: ReadonlyMap<string, Probe> = new Map<string, Probe>([
  [
    "a11y",
    {
      async run() {
        await runBrowser(["snapshot", "--aria", "--path", "axe.aria.txt"]);

        return inspect<Check[]>("a11y");
      },
    },
  ],
  ["targets", { run: () => inspect<Check[]>("targets") }],
  [
    "log-health",
    {
      flags: gestureFlags,
      async run(context) {
        const browser = openCase(context.instance);

        if (!browser) throw new Error("Open a workbench case before checking log health.");

        return logHealth(context.instance.devtoolsPort, browser, context.gesture);
      },
    },
  ],
  [
    "viewports",
    {
      matrix: true,
      async run(context, { runDir }) {
        const evidence = outputPath("viewport.png", runDir);
        await runBrowser(["screenshot", "--path", evidence]);

        type Widths = { scrollWidth: number; clientWidth: number };

        const widths = await inspect<{ document: Widths; caseRoot: Widths }>("viewport");
        const browser = openCase(context.instance);

        if (!browser) throw new Error("The case has no recorded roots");

        const roots = await withMcp(context.instance.devtoolsPort, (client) =>
          reconcileRoots(client, browser.sessions),
        );

        const checks: Check[] = [
          rootCheck(roots, evidence),
          ...Object.entries(widths).map(([scope, { scrollWidth, clientWidth }]): Check => ({
            rule: scope === "document" ? "horizontal-overflow" : "case-root-overflow",
            status: scrollWidth <= clientWidth ? "PASS" : "FAIL",
            expected: "scrollWidth ≤ clientWidth",
            found: `${scope} scrollWidth ${scrollWidth} CSS px, clientWidth ${clientWidth} CSS px`,
            evidence,
          })),
        ];

        writeJson(outputPath("viewport.json", runDir), { ...widths, roots, checks });

        return checks;
      },
    },
  ],
]);

function parseGesture(values: ReturnType<typeof parseOptions>["values"]) {
  if (!values.gesture) {
    if (gestureFlags.slice(1).some((flag) => Object.hasOwn(values, flag)))
      throw new Error("Gesture options require --gesture");

    return undefined;
  }

  const axis = values.axis ?? "horizontal";
  const distance = values.distance ?? "-0.45";

  if (axis !== "horizontal" && axis !== "vertical")
    throw new Error("Expected --axis horizontal or vertical");

  if (
    !distance.trim() ||
    !Number.isFinite(Number(distance)) ||
    Math.abs(Number(distance)) > 1 ||
    Number(distance) === 0
  )
    throw new Error("Expected nonzero --distance between -1 and 1. Found " + distance);

  return {
    role: required(values.role, "--role with --gesture"),
    name: required(values.name, "--name with --gesture (use an empty string for an unnamed role)"),
    axis,
    distance,
    maxMessages:
      values["max-messages"] === undefined
        ? defaultMaxMessages
        : integer(values["max-messages"], "--max-messages"),
  };
}

function parseOptions(command: string, args: string[], selected: [string, Probe][]) {
  return commandArgs(command, args, options, [
    "all-cases",
    "component",
    ...(selected.some(([, probe]) => !probe.matrix) ? ["viewport"] : []),
    ...selected.flatMap(([, probe]) => probe.flags ?? []),
  ]);
}

async function runProbe(
  context: Context,
  name: string,
  probe: Probe,
  viewport: Viewport,
  batchDir?: string,
) {
  const result: ProbeResult = {
    caseId: context.caseId,
    probe: name,
    viewport: viewport.name,
    checks: [],
  };

  let run: Run | undefined;

  try {
    if (probe.matrix) run = await open(context, viewport);
    else {
      context.run ??= await open(context, viewport);
      run = context.run;
    }

    if (run.failure) throw new Error(run.failure);
    result.checks = await probe.run(context, run);
  } catch (error) {
    const evidence = run
      ? outputPath(probe.matrix ? "viewport.json" : name + "-error.json", run.runDir)
      : batchDir
        ? outputPath(`${context.caseId}/${name}-${viewport.name}-error.json`, batchDir)
        : "";

    const screenshot = run ? outputPath("open-failed.png", run.runDir) : "";

    const check: Check = {
      rule: run?.failure ? "case-connected" : "probe-execution",
      status: "FAIL",
      expected: "mounted case with connected DevTools roots and a completed probe",
      found: errorMessage(error),
      evidence: screenshot && existsSync(screenshot) ? screenshot : evidence,
    };

    result.checks = [check];

    if (evidence) writeJson(evidence, result);
  }

  return result;
}

function printResult(result: ProbeResult) {
  for (const { status, rule, expected, found, evidence } of result.checks) {
    console.log(
      `${status} ${result.caseId} / ${result.probe} / ${result.viewport} / ${rule} | expected ${expected}; found ${found}${evidence ? " | " + evidence : ""}`,
    );

    if (status === "FAIL") process.exitCode = 1;
  }
}

function summarize(results: ProbeResult[], runDir: string, complete: boolean) {
  const rows = results.map(({ caseId, probe, viewport, checks }) => ({
    caseId,
    probe,
    viewport,
    passed: checks.filter(({ status }) => status === "PASS").length,
    failed: checks.filter(({ status }) => status === "FAIL").length,
    warnings: checks.filter(({ status }) => status === "WARN").length,
  }));

  const json = outputPath("summary.json", runDir);
  const report = outputPath("summary.txt", runDir);

  const table = [
    "Case | Probe | Viewport | Pass | Fail | Warn",
    ...rows.map(({ caseId, probe, viewport, passed, failed, warnings }) =>
      [caseId, probe, viewport, passed, failed, warnings].join(" | "),
    ),
  ].join("\n");

  writeJson(json, { complete, rows, results });
  writeFileSync(report, table + "\n");

  if (complete) console.log(`\n${table}\n\nSummary JSON: ${json}\nSummary text: ${report}`);
}

async function main() {
  const [command = "", ...args] = process.argv.slice(2);
  const selected = [...probes].filter(([name]) => name === command || command === "all");

  if (!selected.length)
    throw new Error("Expected probe.ts a11y, targets, viewports, log-health, or all");
  const { positionals, values } = parseOptions(command, args, selected);
  const batch = values["all-cases"];
  const components = values.component ?? [];
  const caseId = positionals[0];

  if (positionals.length > 1 || (batch && caseId !== undefined))
    throw new Error("Expected at most one Component/case or --all-cases");

  if (components.length && !batch) throw new Error("--component requires --all-cases");

  if (caseId !== undefined) caseSegments(caseId);

  const gesture = parseGesture(values);
  const instance = getInstance();
  const current = !batch && caseId === undefined ? openCase(instance) : undefined;

  const recordedViewport =
    current && readJson<{ viewport: Viewport }>(current.runDir + "/run.json")?.viewport;

  const viewportName = values.viewport ?? recordedViewport?.name ?? "tablet portrait";
  const viewport = viewports.find(({ name }) => name === viewportName);

  if (!viewport) throw new Error("Expected one of the Playwright viewports. Found " + viewportName);

  const cases = batch
    ? (await listCases()).filter(
        (id) => !components.length || components.includes(caseSegments(id)[0] ?? ""),
      )
    : [required(caseId ?? current?.caseId, "a Component/case, --all-cases, or an open case")];

  if (!cases.length) throw new Error("No workbench cases match the requested components");

  const results: ProbeResult[] = [];
  const summaryDir = batch ? startRun("batch/probes", viewport) : undefined;
  const journal = summaryDir ? outputPath("summary.jsonl", summaryDir) : undefined;

  if (summaryDir && journal) {
    writeFileSync(journal, "");
    summarize(results, summaryDir, false);
    console.log("Batch evidence: " + summaryDir);
  }

  for (const id of cases) {
    const context: Context = { instance, caseId: id, gesture };

    if (current && values.viewport === undefined) context.run = { runDir: current.runDir };

    for (const [name, probe] of selected) {
      for (const size of probe.matrix ? viewports : [viewport]) {
        const result = await runProbe(context, name, probe, size, summaryDir);
        results.push(result);

        if (summaryDir && journal) {
          appendFileSync(journal, JSON.stringify(result) + "\n");
          summarize(results, summaryDir, false);
        }

        printResult(result);
      }
    }
  }

  if (summaryDir) summarize(results, summaryDir, true);
}

await main().catch(failCli);
