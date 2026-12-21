import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";
import type { CheckResult } from "everystate";

const root = "SyncScheduler";

const repository = resolve(import.meta.dirname, "../../../..");

const directory = resolve(repository, ".agents/skills/verify-sync-scheduler");

/** The checked-in scheduler configurations. */
export const configs = [
  "Node",
  "Cloudflare",
  "CloudflareIdle",
  "CloudflareQuery",
  "CloudflareDefect",
  "CloudflareStep",
] as const;

type SchedulerConfig = (typeof configs)[number];

/** Load the checked-in scheduler model and one of its runtime configurations. */
export function schedulerSpec(config: SchedulerConfig) {
  return {
    root,
    modules: { [root]: readFileSync(resolve(directory, `${root}.tla`), "utf8") },
    config: readFileSync(resolve(directory, `${config}.cfg`), "utf8"),
  };
}

const launcher = resolve(
  dirname(createRequire(import.meta.url).resolve("everystate")),
  "../bin/everystate.mjs",
);

/**
 * Check a checked-in configuration with everystate's command line, which runs the native build on
 * every core. The Node configuration's liveness check takes over a minute on the single-threaded
 * WASM build and about ten seconds here. The launcher falls back to WASM on unsupported platforms.
 */
export async function checkNatively(config: SchedulerConfig): Promise<CheckResult> {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [launcher, "-json", "-workers", "auto", "-config", `${config}.cfg`, `${root}.tla`],
    { cwd: directory, maxBuffer: 64 * 1024 * 1024 },
  ).catch((error: { readonly stdout?: string }) => ({ stdout: error.stdout ?? "" }));

  return JSON.parse(stdout.trim().split("\n").at(-1) ?? "");
}

/** The repository paths the scheduler model's coverage record describes. */
export const coveredFiles = [
  "apps/server/src/feeds/sync-scheduler.ts",
  "apps/server/src/node/sync-driver.ts",
  "apps/server/src/cloudflare/sync-driver.ts",
  "apps/server/src/cloudflare/worker.ts",
  "apps/server/src/calendars/service.ts",
  "apps/server/src/feeds/ics-subscriptions.ts",
  "apps/server/src/feeds/google-calendars.ts",
  "apps/server/src/feeds/caldav-calendars.ts",
] as const;

/**
 * Fingerprint the covered files: a SHA-256 over the JSON array of each path
 * and its contents, in order, with CRLF line endings read as LF. It depends
 * only on the files, so it survives squash merges and rebases, and any edit
 * to a covered file changes it.
 */
export function coverageFingerprint(
  files: ReadonlyArray<readonly [path: string, contents: string]> = coveredFiles.map((path) => [
    path,
    readFileSync(resolve(repository, path), "utf8"),
  ]),
) {
  const normalized = files.map(([path, contents]) => [path, contents.replaceAll("\r\n", "\n")]);
  const digest = createHash("sha256").update(JSON.stringify(normalized)).digest("hex");

  return `sha256:${digest}`;
}

/** Every fingerprint recorded in the skill's coverage record. A valid record has exactly one. */
export function recordedFingerprints() {
  const skill = readFileSync(resolve(directory, "SKILL.md"), "utf8");

  return Array.from(
    skill.matchAll(/^\*\*Covered fingerprint:\*\* `(sha256:[0-9a-f]{64})`$/gm),
    (match) => match[1],
  );
}
