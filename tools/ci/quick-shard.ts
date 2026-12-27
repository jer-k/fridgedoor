import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { JSONReport, JSONReportSuite } from "@playwright/test/reporter";
import timings from "./quick-shard-timings.json" with { type: "json" };

const playwrightCli = createRequire(import.meta.url).resolve("@playwright/test/cli");

const defaultCaseMilliseconds = 3_000;

type Shard = {
  files: string[];
  cases: number;
  milliseconds: number;
};

/** Put the longest files on the lightest shard first, keeping each file's projects together. */
function planShards(
  suites: readonly JSONReportSuite[],
  millisecondsPerCase: Readonly<Record<string, number>>,
  total: number,
): Shard[] {
  const counts = new Map<string, number>();

  function countCases(suite: JSONReportSuite) {
    for (const spec of suite.specs) {
      counts.set(spec.file, (counts.get(spec.file) ?? 0) + spec.tests.length);
    }

    suite.suites?.forEach(countCases);
  }

  suites.forEach(countCases);

  if (!Number.isSafeInteger(total) || total < 1 || total > counts.size) {
    throw new Error(`Cannot divide ${counts.size} discovered files into ${total} nonempty shards`);
  }

  const files = Array.from(counts, ([file, cases]) => ({
    file,
    cases,
    milliseconds: cases * (millisecondsPerCase[file] ?? defaultCaseMilliseconds),
  }));

  files.sort(
    (a, b) => b.milliseconds - a.milliseconds || (a.file < b.file ? -1 : Number(a.file > b.file)),
  );

  const shards = Array.from({ length: total }, (): Shard => ({
    files: [],
    cases: 0,
    milliseconds: 0,
  }));

  for (const { file, cases, milliseconds } of files) {
    const shard = shards.reduce((lightest, next) =>
      next.milliseconds < lightest.milliseconds ? next : lightest,
    );

    shard.files.push(file);
    shard.cases += cases;
    shard.milliseconds += milliseconds;
  }

  return shards;
}

/** Use a case-sensitive, exact Playwright positional filter for an absolute path. */
function fileFilter(path: string) {
  const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  return `/^${escaped}$/`;
}

function runShard() {
  const [, , browser, shard, mode, ...extra] = process.argv;
  const suite = process.env["E2E_SUITE"];
  const [, indexText, totalText] = shard?.match(/^([1-9]\d*)\/([1-9]\d*)$/) ?? [];
  const index = Number(indexText);
  const total = Number(totalText);

  if (
    process.env["E2E_MATRIX"] !== "quick" ||
    (suite !== "app" && suite !== "components") ||
    (browser !== "chromium" && browser !== "webkit") ||
    !Number.isSafeInteger(index) ||
    !Number.isSafeInteger(total) ||
    index > total ||
    (mode !== undefined && mode !== "--list") ||
    extra.length > 0
  ) {
    throw new Error(
      "Set E2E_MATRIX=quick and E2E_SUITE=app or components. " +
        "Usage: node tools/ci/quick-shard.ts <chromium|webkit> <index/total> [--list]",
    );
  }

  const args = [
    playwrightCli,
    "test",
    `--project=${browser} / *`,
    "--forbid-only",
    suite === "app" && browser === "webkit" ? "--workers=3" : "--workers=4",
    "--global-timeout=900000",
  ];

  const directory = mkdtempSync(join(tmpdir(), "fridgedoor-quick-shard-"));

  try {
    const discoveryFile = join(directory, "discovery.json");

    const discovery = spawnSync(
      process.execPath,
      [...args, "--list", "--no-deps", "--reporter=json"],
      {
        encoding: "utf8",
        env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: discoveryFile },
        maxBuffer: 8 * 1024 * 1024,
      },
    );

    if (discovery.error) throw discovery.error;

    const report: JSONReport | undefined = existsSync(discoveryFile)
      ? JSON.parse(readFileSync(discoveryFile, "utf8"))
      : undefined;

    if (discovery.status !== 0 || !report || report.errors.length > 0) {
      throw new Error(
        [
          `Playwright discovery failed (${discovery.signal ?? discovery.status})`,
          ...(report?.errors.map((error) => error.message) ?? []),
          discovery.stderr,
          !report ? discovery.stdout : "",
        ].join("\n"),
      );
    }

    const weights = timings.millisecondsPerCase[suite][browser];
    const shards = planShards(report.suites, weights, total);
    const selection = shards[index - 1];
    const discoveredCases = shards.reduce((count, planned) => count + planned.cases, 0);

    if (!selection || discoveredCases !== report.stats.skipped) {
      throw new Error("Quick shard plan does not account for every discovered test");
    }

    console.error(
      `${suite}/${browser} shard ${shard}: ${selection.files.length} files, ` +
        `${selection.cases} cases, ${Math.round(selection.milliseconds / 1000)}s estimated worker time`,
    );

    const filters = selection.files.map((file) => fileFilter(resolve(report.config.rootDir, file)));
    const listing = mode === "--list" ? ["--list", "--reporter=json"] : [];

    const result = spawnSync(process.execPath, [...args, ...listing, ...filters], {
      stdio: "inherit",
    });

    if (result.error) throw result.error;

    if (result.signal) throw new Error(`Playwright was terminated by ${result.signal}`);

    return result.status ?? 1;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    process.exitCode = runShard();
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
