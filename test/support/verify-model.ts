import { startVitest } from "vitest/node";

const suites = new Map<string, string[]>([
  ["admin-access", ["apps/server/test/admin/", "apps/web/test/pages/admin.play.test.ts"]],
  ["allowances", ["apps/server/test/allowances/", "apps/web/test/allowances/"]],
  [
    "calendar",
    [
      "apps/server/test/calendar-verification/",
      "packages/calendar/test/edits.test.ts",
      "packages/calendar/test/sql/",
    ],
  ],
  ["carousel-rotation", ["packages/components/test/carousel-rotation"]],
  [
    "departure-checklists",
    [
      "apps/server/test/departure-preparation/",
      "apps/web/test/calendars/components/event-preparation-editor.scene.test.ts",
      "apps/web/test/calendars/components/preparation-items.play.test.ts",
      "apps/web/test/today/components/today-departure.test.ts",
    ],
  ],
  [
    "display-pairing",
    [
      "apps/server/test/displays/",
      "apps/web/test/displays/components/pairing-settings.play.test.ts",
    ],
  ],
  [
    "household-changes",
    ["apps/web/test/household-changes/services/household-changes", "apps/server/test/changes/"],
  ],
  ["kitchen-timers", ["apps/server/test/kitchen-timers/", "apps/web/test/kitchen-timers/"]],
  ["meals", ["apps/server/test/dinners/", "apps/web/test/meals/"]],
  [
    "members-time-zone",
    [
      "apps/server/test/members/",
      "apps/server/test/household-time-zone/",
      "apps/web/test/household/components/household-settings",
      "apps/web/test/household/components/household-time-zone",
    ],
  ],
  [
    "outage-display",
    [
      "apps/web/test/components/app-shell/outage-display",
      "apps/web/test/domain/api/read-outage.test.ts",
    ],
  ],
  ["reminders", ["apps/server/test/reminders/", "apps/web/test/reminders/"]],
  ["rewards", ["apps/server/test/rewards/"]],
  ["shared-lists", ["apps/server/test/lists/", "apps/web/test/lists/"]],
  [
    "sync-scheduler",
    ["apps/server/test/feeds/sync-scheduler", "apps/server/test/feeds/ics-subscriptions.test.ts"],
  ],
  ["task-completions", ["apps/server/test/tasks/task-completions"]],
  ["wall-idle-return", ["apps/web/test/components/app-shell/wall-idle-return"]],
]);

const [component, ...extra] = process.argv.slice(2);

const files = suites.get(component ?? "");

if (process.env.CI) {
  process.stderr.write("Formal verification runs only during local development.\n");
  process.exitCode = 1;
} else if (!component || !files || extra.length) {
  process.stderr.write(`Usage: pnpm verify:model <component>\n${[...suites.keys()].join(", ")}\n`);
  process.exitCode = 1;
} else {
  await startVitest(files, {
    config: false,
    watch: false,
    include: ["{apps,packages}/*/test/**/*.test.ts"],
    env: { FRIDGEDOOR_VERIFY_MODEL: component },
  });
}
