import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const repository = resolve(import.meta.dirname, "../../../../..");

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
  "apps/web/src/announcements/components/today-announcements.ts",
  "apps/web/src/app.ts",
  "apps/web/src/calendars/components/calendar-chores.ts",
  "apps/web/src/calendars/components/day-agenda.ts",
  "apps/web/src/calendars/components/month-view.ts",
  "apps/web/src/calendars/components/occurrence-details.ts",
  "apps/web/src/calendars/components/time-views.ts",
  "apps/web/src/components/keep-panel-focus.ts",
  "apps/web/src/calendars/components/preparation-items.ts",
  "apps/web/src/components/read-outage-notice.ts",
  "apps/web/src/countdowns/components/countdown-settings.ts",
  "apps/web/src/domain/api/read-outage.ts",
  "apps/web/src/kitchen-timers/components/kitchen-timers.ts",
  "apps/web/src/pages/calendar.ts",
  "apps/web/src/pages/meals.ts",
  "apps/web/src/api/queries/retry-failed-read.ts",
  "apps/web/src/rewards/components/rewards-progress.ts",
  "apps/web/src/components/app-shell/app-shell.ts",
  "apps/web/src/components/app-shell/outage-probe.ts",
  "apps/web/src/tasks/components/task-board.ts",
  "apps/web/src/tasks/components/task-editor.ts",
  "apps/web/src/tasks/components/task-routine.ts",
  "apps/web/src/tasks/components/task-streaks.ts",
  "apps/web/src/today/components/today-dashboard.ts",
  "apps/web/src/today/components/today-departure.ts",
  "apps/web/src/weather/components/today-weather.ts",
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
