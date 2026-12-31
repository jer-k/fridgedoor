import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { conform, init, type Observation } from "everystate";
import { expect } from "vitest";

const repository = resolve(import.meta.dirname, "../../../..");

const directory = resolve(repository, ".agents/skills/verify-reminders");

export const configs = {
  Actions: "ReminderActions",
  Receipts: "ReminderActions",
  Visibility: "ReminderEligibility",
  Sources: "ReminderEligibility",
  Inbox: "ReminderInbox",
  Exceptions: "ReminderExceptions",
} as const;

export function reminderSpec(config: keyof typeof configs) {
  const root = configs[config];

  return {
    root,
    modules: { [root]: readFileSync(resolve(directory, `${root}.tla`), "utf8") },
    config: readFileSync(resolve(directory, `${config}.cfg`), "utf8"),
  };
}

const covered = [
  "packages/domain/src/reminders.ts",
  "packages/domain/src/calendar.ts",
  "apps/server/src/migrations/index.ts",
  "apps/server/src/travel/cleanup.ts",
  "apps/server/src/calendars/api.ts",
  "apps/web/src/calendars/components/event-reminder-exception-editor.ts",
  "apps/web/src/calendars/components/event-travel-editor.ts",
  "apps/web/src/reminders/queries/get-event-reminder-exception.ts",
  "packages/calendar/src/model.ts",
  "packages/calendar/src/sql/index.ts",
  "apps/server/src/reminders/api.ts",
  "apps/server/src/reminders/migration.ts",
  "apps/server/src/reminders/service.ts",
  "apps/server/src/reminders/store.ts",
  "apps/server/src/tasks/store.ts",
  "apps/server/src/tasks/occurrences.ts",
  "apps/server/src/travel/service.ts",
  "apps/server/src/household-time-zone/store.ts",
  "apps/web/src/reminders/components/reminder-center.ts",
  "apps/web/src/reminders/components/reminder-inbox.ts",
  "apps/web/src/reminders/components/reminder-settings.ts",
  "apps/web/src/reminders/queries/reminder-read.ts",
  "apps/web/src/reminders/queries/get-reminder-settings.ts",
  "apps/web/src/reminders/queries/list-reminders.ts",
  "apps/web/src/components/app-shell/app-shell.ts",
];

export function reminderFingerprint() {
  const files = covered.map((path) => [
    path,
    readFileSync(resolve(repository, path), "utf8").replaceAll("\r\n", "\n"),
  ]);

  return `sha256:${createHash("sha256").update(JSON.stringify(files)).digest("hex")}`;
}

export function recordedFingerprints() {
  const skill = readFileSync(resolve(directory, "SKILL.md"), "utf8");

  return Array.from(
    skill.matchAll(/^\*\*Covered fingerprint:\*\* `(sha256:[0-9a-f]{64})`$/gm),
    (match) => match[1],
  );
}

export async function checkTrace(
  config: keyof typeof configs,
  trace: Observation[],
  line: number,
  corrupt: NonNullable<Observation["state"]>,
) {
  if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
  await init();
  const spec = reminderSpec(config);
  const result = conform({ ...spec, trace });
  expect(result.status, JSON.stringify({ result, trace }, null, 2)).toBe("conforms");
  expect(result.matched).toBe(trace.length);

  const altered = trace.map((entry, index) =>
    index === line - 1 ? { ...entry, state: { ...entry.state, ...corrupt } } : entry,
  );

  const mismatch = conform({ ...spec, trace: altered });
  expect(mismatch.status, JSON.stringify(mismatch)).toBe("mismatch");
  expect(mismatch.line).toBe(line);
}
