#!/usr/bin/env node
import { appendFileSync, chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium, expect } from "@playwright/test";
import type { Page, WebSocket } from "@playwright/test";
import {
  drag,
  finishSettle,
  setReducedMotion,
} from "../../../../e2e/support/browser-interactions.ts";
import { viewports } from "../../../../e2e/support/viewports.ts";
import {
  browserFile,
  caseSegments,
  commandArgs,
  detached,
  errorMessage,
  failCli,
  getInstance,
  integer,
  isAlive,
  outputPath,
  processTree,
  readJson,
  removeRecord,
  required,
  retry,
  root,
  sameProcess,
  scratch,
  startRun,
  terminate,
  waitForExit,
  withLifecycleLock,
  workbenchUrl,
  writeJson,
} from "./common.ts";
import type { BrowserRecord, Instance, ProcessIdentity } from "./common.ts";
import { waitForSessions } from "./mcp.ts";
import { inspectPage } from "./probe-page.ts";

const options = {
  viewport: { type: "string" },
  bare: { type: "boolean" },
  role: { type: "string" },
  label: { type: "string" },
  "within-role": { type: "string" },
  "within-name": { type: "string" },
  value: { type: "string" },
  absent: { type: "boolean" },
  name: { type: "string" },
  text: { type: "string" },
  attr: { type: "string" },
  disabled: { type: "boolean" },
  enabled: { type: "boolean" },
  distance: { type: "string" },
  input: { type: "string", default: "touch" },
  rest: { type: "boolean" },
  axis: { type: "string" },
  aria: { type: "boolean" },
  path: { type: "string" },
} satisfies NonNullable<Parameters<typeof parseArgs>[0]>["options"];

const locatorOptions = ["role", "name", "label", "within-role", "within-name"];

const commandOptions: ReadonlyMap<string, readonly string[]> = new Map([
  ["open", ["viewport", "bare"]],
  ["click", locatorOptions],
  ["tap", locatorOptions],
  ["fill", [...locatorOptions, "value"]],
  ["select", [...locatorOptions, "value"]],
  ["expect", [...locatorOptions, "text", "attr", "disabled", "enabled", "value", "absent"]],
  ["swipe", [...locatorOptions, "distance", "input", "rest", "axis"]],
  ["settle", locatorOptions],
  ["key", []],
  ["clock", []],
  ["media", []],
  ["snapshot", ["aria", "path"]],
  ["screenshot", ["path"]],
  ["run-dir", []],
  ["close", []],
]);

function parseCommand(command: string, args: string[]) {
  const accepted = commandOptions.get(command);

  if (!accepted) throw new Error("Unknown browser command: " + command);

  return commandArgs(command, args, options, accepted);
}

async function drive(page: Page, runDir: string, argv: string[], caseId: string) {
  const [command = "", ...args] = argv;

  if (command === "inspect-probe")
    return JSON.stringify(await inspectPage(page, runDir, caseId, args));

  const { positionals, values } = parseCommand(command, args);
  const [subcommand, arg] = positionals;

  if (
    positionals.length > 2 ||
    (subcommand !== undefined && command !== "clock" && command !== "media" && command !== "key") ||
    (arg !== undefined && command !== "clock" && command !== "media")
  ) {
    throw new Error("Unexpected positional arguments for " + command);
  }

  const byRole = (scope: Page | ReturnType<Page["getByRole"]>, role: string, name: string) =>
    // SAFETY: Playwright validates the CLI-supplied ARIA role when it resolves the locator.
    scope.getByRole(role as Parameters<Page["getByRole"]>[0], { name, exact: true });

  const target = async () => {
    const withinRole = values["within-role"];
    const withinName = values["within-name"];

    if ((withinRole === undefined) !== (withinName === undefined))
      throw new Error("Use --within-role and --within-name together");

    const scope =
      withinRole === undefined
        ? undefined
        : byRole(page, withinRole, required(withinName, "--within-name"));

    if (scope)
      await expect(
        scope,
        `Expected exactly one scope for ${withinRole} ${JSON.stringify(withinName)}`,
      ).toHaveCount(1);

    if (values.label !== undefined) {
      if (values.role !== undefined || values.name !== undefined)
        throw new Error("Use --label or --role with --name");

      return (scope ?? page).getByLabel(values.label, { exact: true });
    }

    return byRole(
      scope ?? page,
      required(values.role, "--role"),
      required(values.name, "--name (use an empty string for an unnamed role)"),
    );
  };

  const name = JSON.stringify(values.label ?? values.name);

  switch (command) {
    case "click":
      await (await target()).click();

      return "Clicked " + name;
    case "tap":
      await (await target()).tap();

      return "Tapped " + name;
    case "fill":
      await (await target()).fill(required(values.value, "--value"));

      return "Filled " + name;
    case "select":
      await (await target()).selectOption({ value: required(values.value, "--value") });

      return "Selected option in " + name;
    case "expect": {
      const locator = await target();
      const assert = expect(locator);

      if (values.disabled && values.enabled)
        throw new Error("--disabled and --enabled are mutually exclusive");

      if (values.absent) {
        if (
          values.text !== undefined ||
          values.attr !== undefined ||
          values.value !== undefined ||
          values.disabled ||
          values.enabled
        )
          throw new Error("--absent cannot be combined with another expectation");

        await assert.toHaveCount(0);

        return "Absent " + name;
      }

      await assert.toBeVisible();

      if (values.value !== undefined) await assert.toHaveValue(values.value);

      if (values.text !== undefined) await assert.toHaveText(values.text);

      if (values.disabled) await assert.toBeDisabled();

      if (values.enabled) await assert.toBeEnabled();

      if (values.attr !== undefined) {
        const match = /^([^=]+)(?:=(.*))?$/su.exec(values.attr);

        if (!match?.[1]) throw new Error("Expected --attr name or name=value");

        if (match[2] === undefined) await assert.toHaveAttribute(match[1]);
        else await assert.toHaveAttribute(match[1], match[2]);
      }

      return "Matched " + name;
    }

    case "swipe": {
      const raw = required(values.distance, "--distance");
      const distance = Number(raw);

      if (!raw.trim() || !Number.isFinite(distance) || Math.abs(distance) > 1 || distance === 0) {
        throw new Error("Expected nonzero --distance between -1 and 1. Found " + raw);
      }

      const input = values.input;

      if (input !== "touch" && input !== "mouse")
        throw new Error("Expected touch or mouse. Found " + input);
      const axis = values.axis ?? "horizontal";

      if (axis !== "horizontal" && axis !== "vertical")
        throw new Error("Expected horizontal or vertical. Found " + axis);
      await drag(page, await target(), input, distance, values.rest, axis);

      return "Swiped " + name;
    }

    case "settle":
      await finishSettle(page, await target());

      return "Settled " + name;
    case "key":
      await page.keyboard.press(required(subcommand, "a Playwright key"));

      return "Pressed " + subcommand;
    case "clock":
      if (subcommand === "install" && arg === undefined) {
        await page.clock.install({ time: new Date(0) });
        await page.clock.pauseAt(new Date(100));

        return "Installed and paused the clock";
      }

      if (subcommand === "run") {
        await page.clock.runFor(integer(required(arg, "milliseconds"), "milliseconds"));

        return "Advanced clock by " + arg + " ms";
      }

      throw new Error("Expected clock install or clock run <ms>");
    case "media":
      if (subcommand !== "reduced-motion" || (arg !== "reduce" && arg !== "no-preference")) {
        throw new Error("Expected media reduced-motion reduce|no-preference");
      }

      await setReducedMotion(page, arg);

      return "Reduced motion: " + arg;
    case "snapshot":
    case "screenshot": {
      if (command === "snapshot" && !values.aria) throw new Error("Expected snapshot --aria");
      const requested = required(values.path, "--path");
      const path = outputPath(requested, runDir);
      mkdirSync(dirname(path), { recursive: true });

      if (command === "snapshot") {
        const snapshot = await page.locator("body").ariaSnapshot({ timeout: 5000 });
        writeFileSync(outputPath(requested, runDir), snapshot + "\n");
      } else {
        await page.screenshot({ path, timeout: 5000 });
      }

      return path;
    }

    default:
      throw new Error("Unknown browser command: " + command);
  }
}

function trackPageRoots(page: Page, instance: Instance) {
  const roots = new Map<WebSocket, string[]>();
  let revision = 0;
  const current = () => [...new Set([...roots.values()].flat())].sort();
  const controlUrl = `ws://127.0.0.1:${instance.devtoolsPort}/control`;

  page.on("websocket", (socket) => {
    if (socket.url() !== controlUrl) return;
    roots.set(socket, []);

    socket.on("framesent", ({ payload }) => {
      const frame: { sessions?: string[] } = JSON.parse(String(payload));

      if (Array.isArray(frame.sessions)) {
        const previous = JSON.stringify(current());
        roots.set(socket, frame.sessions);

        if (previous !== JSON.stringify(current())) revision++;
      }
    });
    socket.on("close", () => {
      const previous = JSON.stringify(current());
      roots.delete(socket);

      if (previous !== JSON.stringify(current())) revision++;
    });
  });

  return () => ({ roots: current(), revision });
}

async function openPage(page: Page, instance: Instance, caseId: string, bare: boolean) {
  const url =
    workbenchUrl(instance.port) +
    caseSegments(caseId).map(encodeURIComponent).join("/") +
    (bare ? "?bare" : "");

  const response = await page.goto(url);

  if (!response?.ok())
    throw new Error("Expected a workbench case at " + url + ". Found HTTP " + response?.status());

  const ready = page.locator("[data-workbench-ready]");

  const failure = page
    .locator("#root pre")
    .or(page.getByText(`Case "${caseId}" not found.`, { exact: true }));

  await expect(ready.or(failure).first()).toBeAttached({ timeout: 30_000 });

  if (!(await ready.count()))
    throw new Error("Case failed to mount: " + (await failure.first().innerText()));
}

async function serve(socketPath: string, instance: Instance, identity: ProcessIdentity) {
  const browser = await chromium.launch();

  const record: BrowserRecord = {
    ...identity,
    socket: socketPath,
    instance: { pid: instance.pid, startTicks: instance.startTicks },
    caseId: null,
    runDir: null,
    sessions: [],
  };

  let page: Page | undefined;
  let pageRoots: ReturnType<typeof trackPageRoots> | undefined;
  let queue = Promise.resolve();

  async function execute(argv: string[]) {
    const [command] = argv;

    if (command === "open") {
      const { positionals, values } = parseCommand(command, argv.slice(1));

      const caseId = required(positionals[0], "Component/case");

      if (positionals.length !== 1) throw new Error("Expected one Component/case ID");

      const viewport = viewports.find(
        ({ name }) => name === (values.viewport ?? "tablet portrait"),
      );

      if (!viewport)
        throw new Error("Expected one of the Playwright viewports. Found " + values.viewport);

      const runDir = startRun(caseId, viewport);
      record.caseId = caseId;
      record.runDir = runDir;
      record.sessions = [];
      writeJson(browserFile, record);
      await page?.context().close();
      page = undefined;

      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        hasTouch: true,
      });

      try {
        page = await context.newPage();
        page.setDefaultTimeout(5000);
        const tracked = trackPageRoots(page, instance);
        pageRoots = tracked;
        await openPage(page, instance, caseId, values.bare ?? false);
        record.sessions = await waitForSessions(instance.devtoolsPort, () => tracked().roots);
        writeJson(browserFile, record);
      } catch (error) {
        await page
          ?.screenshot({ path: outputPath("open-failed.png", runDir), timeout: 5000 })
          .catch((captureError) => console.warn(errorMessage(captureError)));
        page = undefined;
        await context.close();
        throw error;
      }

      return `Opened ${caseId} in ${viewport.name} and connected ${record.sessions.length} DevTools session(s)\n${runDir}`;
    }

    const runDir = record.runDir;

    if (!page || !runDir || !record.sessions.length)
      throw new Error("Open a workbench case first.");

    if (command === "inspect-roots") return JSON.stringify(pageRoots?.());

    return drive(page, runDir, argv, required(record.caseId ?? undefined, "an open case ID"));
  }

  const server = createServer((incoming, response) => {
    incoming.setEncoding("utf8");
    let json = "";
    incoming.on("data", (chunk: string) => {
      json += chunk;
    });
    incoming.on("end", () => {
      queue = queue.then(async () => {
        try {
          const argv: string[] = JSON.parse(json);

          if (argv.length === 1 && argv[0] === "ready") {
            response.end("Ready");

            return;
          }

          if (argv.length === 1 && argv[0] === "close") {
            await browser.close();
            server.close();
            response.end("Browser closed");

            return;
          }

          try {
            const result = await execute(argv);

            if (record.runDir) {
              appendFileSync(
                join(record.runDir, "actions.jsonl"),
                JSON.stringify({ time: new Date().toISOString(), argv, result }) + "\n",
              );
            }

            response.end(result);
          } catch (error) {
            const failure = errorMessage(error);

            if (record.runDir) {
              appendFileSync(
                join(record.runDir, "actions.jsonl"),
                JSON.stringify({ time: new Date().toISOString(), argv, failure }) + "\n",
              );
            }

            throw error;
          }
        } catch (error) {
          response.statusCode = 400;
          response.end(errorMessage(error));
        }
      });
    });
  });

  try {
    await new Promise<void>((ready, fail) => {
      server.once("error", fail);
      server.listen(socketPath, ready);
    });
    chmodSync(socketPath, 0o600);
    writeJson(browserFile, record);
    await new Promise<void>((resolve) => {
      server.once("close", resolve);
      browser.once("disconnected", () => server.close());
    });
  } finally {
    await browser.close();

    removeRecord(browserFile, identity);
    rmSync(socketPath, { force: true });
  }
}

function send(socketPath: string, argv: string[], timeout = 60_000) {
  return new Promise<string>((resolve, reject) => {
    const outgoing = request(
      { socketPath, method: "POST", path: "/", agent: false },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          body += chunk;
        });
        response.on("error", reject);
        response.on("end", () => {
          if (response.statusCode === 200) resolve(body);
          else reject(new Error(body));
        });
      },
    );

    outgoing.on("error", reject);
    outgoing.setTimeout(timeout, () => outgoing.destroy(new Error("Browser command timed out")));
    outgoing.end(JSON.stringify(argv));
  });
}

async function runCommand(command: string, argv: string[], evidencePath?: string) {
  let record = readJson<BrowserRecord>(browserFile);

  if (command === "close") {
    if (!record) {
      console.log("Browser already closed");

      return;
    }

    const processes = processTree(record);

    if (processes.length) {
      try {
        await send(record.socket, argv, 3000);
        await waitForExit(processes, 3000);
      } catch (error) {
        console.warn("Browser shutdown over the socket failed: " + errorMessage(error));
        await terminate([...processTree(record), ...processes]);
      }
    }

    removeRecord(browserFile, record);
    rmSync(record.socket, { force: true });
    console.log(processes.length ? "Browser closed" : "Browser already closed");

    return;
  }

  if (evidencePath !== undefined && (!record?.sessions.length || !isAlive(record))) {
    outputPath(evidencePath);
  }

  const instance = getInstance();

  if (record && isAlive(record)) {
    const recorded = record.instance;

    if (!sameProcess(recorded, instance)) {
      throw new Error("Browser belongs to another verify instance. Run browser.ts close.");
    }
  } else {
    if (command !== "open") throw new Error("Expected browser.ts open <Component/case> first");
    const socketPath = join(scratch, "browser-" + process.pid + ".sock");
    const log = join(scratch, "browser.log");

    const identity = await detached(
      fileURLToPath(import.meta.url),
      ["--serve", socketPath],
      root,
      log,
    );

    record = {
      ...identity,
      socket: socketPath,
      instance,
      sessions: [],
      caseId: null,
      runDir: null,
    };
    const worker = record;

    try {
      writeJson(browserFile, worker);
      await retry(async () => {
        if (!isAlive(worker) || !sameProcess(readJson<BrowserRecord>(browserFile), worker)) {
          throw new Error("Browser worker exited. See " + log);
        }

        await send(worker.socket, ["ready"], 1000);
      }, 10_000);
    } catch (error) {
      await terminate(processTree(worker));
      removeRecord(browserFile, worker);
      rmSync(worker.socket, { force: true });
      throw error;
    }
  }

  if (command === "run-dir") {
    return required(record.runDir ?? undefined, "an open case with an evidence directory");
  }

  return send(record.socket, argv);
}

async function main() {
  const argv = process.argv.slice(2);
  const [command = "", ...args] = argv;

  if (command === "--serve") {
    const pending = await retry(async () => {
      const record = readJson<BrowserRecord>(browserFile);

      if (!record || record.pid !== process.pid || !isAlive(record) || record.socket !== args[0]) {
        throw new Error("Missing browser worker launch record");
      }

      return record;
    }, 5000);

    const instance = getInstance();

    if (!sameProcess(pending.instance, instance))
      throw new Error("Verify instance changed during browser launch");

    return serve(pending.socket, instance, { pid: pending.pid, startTicks: pending.startTicks });
  }

  const result = await runBrowser(argv);

  if (result !== undefined) console.log(result);
}

/** Use the same worker, lifecycle lock and action recorder as the browser CLI. */
export async function runBrowser(argv: string[]) {
  const [command = "", ...args] = argv;

  if (command === "inspect-probe" || command === "inspect-roots") return runCommand(command, argv);
  const { positionals, values } = parseCommand(command, args);

  if ((command === "close" || command === "run-dir") && positionals.length) {
    throw new Error("Unexpected positional arguments for " + command);
  }

  if (command === "open" || command === "close") {
    return withLifecycleLock(() => runCommand(command, argv));
  }

  return runCommand(command, argv, values.path);
}

if (import.meta.main) await main().catch(failCli);
