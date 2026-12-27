import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const repository = resolve(import.meta.dirname, "../../../..");

const directory = resolve(repository, ".agents/skills/verify-wall-idle-return");

/** Load the checked-in wall idle model and a display configuration. */
export function wallIdleSpec(config: "Return" | "Photos" | "Lag" | "WakeReminders") {
  const root = config === "WakeReminders" ? "ReminderWake" : "WallIdleReturn";

  return {
    root,
    modules: { [root]: readFileSync(resolve(directory, `${root}.tla`), "utf8") },
    config: readFileSync(resolve(directory, `${config}.cfg`), "utf8"),
  };
}

/** The repository paths the wall idle model's coverage record describes. */
export const coveredFiles = [
  "apps/web/src/shell/wall-idle-return.ts",
  "apps/web/src/shell/app-shell.ts",
  "apps/web/src/shell/wall-hold.ts",
  "apps/web/src/shell/reminder-wake.ts",
  "apps/web/src/reminders/reminder-center.ts",
  "apps/web/src/domain/night-schedule.ts",
  "apps/web/src/display/demo-screensaver.ts",
  "apps/web/src/display/wall-idle-preference.ts",
  "apps/web/src/display/display-preferences.ts",
  "apps/web/src/kitchen-timers/finished-timers.ts",
  "packages/components/src/idle-detector.ts",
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
