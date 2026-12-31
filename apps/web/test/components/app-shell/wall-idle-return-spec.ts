import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const repository = resolve(import.meta.dirname, "../../../../..");

const directory = resolve(repository, ".agents/skills/verify-wall-idle-return");

export function wallIdleSpec(config: "Return" | "Photos" | "Lag" | "WakeReminders") {
  const root = config === "WakeReminders" ? "ReminderWake" : "WallIdleReturn";

  return {
    root,
    modules: { [root]: readFileSync(resolve(directory, `${root}.tla`), "utf8") },
    config: readFileSync(resolve(directory, `${config}.cfg`), "utf8"),
  };
}

export const coveredFiles = [
  "apps/web/src/components/app-shell/wall-idle-return.ts",
  "apps/web/src/components/app-shell/app-shell.ts",
  "apps/web/src/components/app-shell/wall-hold.ts",
  "apps/web/src/components/app-shell/reminder-wake.ts",
  "apps/web/src/reminders/components/reminder-center.ts",
  "apps/web/src/domain/displays/night-schedule.ts",
  "apps/web/src/displays/components/demo-screensaver.ts",
  "apps/web/src/displays/services/wall-idle-preference.ts",
  "apps/web/src/displays/services/display-preferences.ts",
  "apps/web/src/components/wall-night-clock.ts",
  "apps/web/src/kitchen-timers/components/finished-timers.ts",
  "packages/components/src/idle-detector.ts",
] as const;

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

export function recordedFingerprints() {
  const skill = readFileSync(resolve(directory, "SKILL.md"), "utf8");

  return Array.from(
    skill.matchAll(/^\*\*Covered fingerprint:\*\* `(sha256:[0-9a-f]{64})`$/gm),
    (match) => match[1],
  );
}
