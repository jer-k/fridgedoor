import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const repository = resolve(import.meta.dirname, "../../../..");

const directory = resolve(repository, ".agents/skills/verify-outage-display");

export function outageDisplaySpec(config: "Display" | "Probe") {
  const root = config === "Display" ? "OutageDisplay" : "OutageProbe";

  return {
    root,
    modules: { [root]: readFileSync(resolve(directory, `${root}.tla`), "utf8") },
    config: readFileSync(resolve(directory, `${config}.cfg`), "utf8"),
  };
}

const coveredFiles = [
  "apps/web/src/announcements/today-announcements.ts",
  "apps/web/src/app.ts",
  "apps/web/src/calendar/calendar-chores.ts",
  "apps/web/src/calendar/day-agenda.ts",
  "apps/web/src/calendar/month-view.ts",
  "apps/web/src/calendar/occurrence-details.ts",
  "apps/web/src/calendar/time-views.ts",
  "apps/web/src/components/keep-panel-focus.ts",
  "apps/web/src/components/preparation-items.ts",
  "apps/web/src/components/read-outage-notice.ts",
  "apps/web/src/countdowns/countdown-settings.ts",
  "apps/web/src/domain/read-outage.ts",
  "apps/web/src/kitchen-timers/kitchen-timers.ts",
  "apps/web/src/pages/calendar.ts",
  "apps/web/src/pages/meals.ts",
  "apps/web/src/queries/retry-failed-read.ts",
  "apps/web/src/rewards/rewards-progress.ts",
  "apps/web/src/shell/app-shell.ts",
  "apps/web/src/shell/outage-probe.ts",
  "apps/web/src/tasks/task-board.ts",
  "apps/web/src/tasks/task-editor.ts",
  "apps/web/src/tasks/task-routine.ts",
  "apps/web/src/tasks/task-streaks.ts",
  "apps/web/src/today/today-dashboard.ts",
  "apps/web/src/today/today-departure.ts",
  "apps/web/src/weather/today-weather.ts",
];

export function outageFingerprint() {
  const files = coveredFiles.map((path) => [
    path,
    readFileSync(resolve(repository, path), "utf8").replaceAll("\r\n", "\n"),
  ]);

  const digest = createHash("sha256").update(JSON.stringify(files)).digest("hex");

  return `sha256:${digest}`;
}

export const recordedFingerprint = () =>
  Array.from(
    readFileSync(resolve(directory, "SKILL.md"), "utf8").matchAll(
      /^\*\*Covered fingerprint:\*\* `(sha256:[0-9a-f]{64})`$/gm,
    ),
    (match) => match[1],
  );
