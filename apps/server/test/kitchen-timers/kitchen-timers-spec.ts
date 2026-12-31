import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const repository = resolve(import.meta.dirname, "../../../..");

const directory = resolve(repository, ".agents/skills/verify-kitchen-timers");

const modules = {
  Lifecycle: "KitchenTimerStore",
  Race: "KitchenTimerStore",
  Projection: "KitchenTimerDisplay",
  Panel: "KitchenTimerDisplay",
} as const;

export type Config = keyof typeof modules;

export function kitchenTimersSpec(config: Config) {
  const root = modules[config];

  return {
    root,
    modules: { [root]: readFileSync(resolve(directory, `${root}.tla`), "utf8") },
    config: readFileSync(resolve(directory, `${config}.cfg`), "utf8"),
  };
}

export const coveredFiles = [
  "packages/domain/src/kitchen-timers.ts",
  "apps/server/src/kitchen-timers/api.ts",
  "apps/server/src/kitchen-timers/store.ts",
  "apps/server/src/migrations/kitchen-timers.ts",
  "apps/server/src/changes/household-changes.ts",
  "apps/web/src/kitchen-timers/components/kitchen-timers.ts",
  "apps/web/src/components/wall-night-clock.ts",
  "apps/web/src/kitchen-timers/components/finished-timers.ts",
  "apps/web/src/kitchen-timers/components/timer-display.ts",
  "apps/web/src/kitchen-timers/queries/list-kitchen-timers.ts",
  "apps/web/src/api/queries/retry-failed-read.ts",
  "apps/web/src/components/app-shell/wall-idle-return.ts",
  "apps/web/src/components/app-shell/app-shell.ts",
] as const;

export function coverageFingerprint() {
  const files = coveredFiles.map((path) => [
    path,
    readFileSync(resolve(repository, path), "utf8").replaceAll("\r\n", "\n"),
  ]);

  return `sha256:${createHash("sha256").update(JSON.stringify(files)).digest("hex")}`;
}

export function recordedFingerprints() {
  return Array.from(
    readFileSync(resolve(directory, "SKILL.md"), "utf8").matchAll(
      /^\*\*Covered fingerprint:\*\* `(sha256:[0-9a-f]{64})`$/gm,
    ),
    (match) => match[1],
  );
}
