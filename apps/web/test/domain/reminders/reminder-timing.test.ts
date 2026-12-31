import { reminderTiming, reminderTimingLabel } from "#domain/reminders/reminder-timing";
import type { Reminder } from "@fridgedoor/domain/reminders";
import { expect, it } from "@effect/vitest";

const base = {
  reminderId: "1".repeat(64),
  version: null,
  title: "Swim practice",
  kind: "event",
  dueAt: "2026-12-22T07:45:00Z",
  appearedAt: null,
  allowedDuringQuietHours: false,
  expiresAt: "2026-12-22T08:15:00Z",
  chore: null,
} satisfies typeof Reminder.Type;

const format = reminderTiming("America/Los_Angeles", "en-US");

it("uses the event start and shows both local dates for a departure across midnight", () => {
  expect(format(base).map(reminderTimingLabel)).toEqual(["Starts Dec 22, 2026 at 12:15 AM PST"]);
  expect(format({ ...base, kind: "departure" }).map(reminderTimingLabel)).toEqual([
    "Leave Dec 21, 2026 at 11:45 PM PST",
    "Starts Dec 22, 2026 at 12:15 AM PST",
  ]);
});

it("shows a chore's actual due time or its saved day and part without the reminder trigger time", () => {
  const chore = { ...base, kind: "chore", expiresAt: null } as const;

  expect(format({ ...chore, chore: { day: null, partOfDay: null, dueAt: null } })).toEqual([]);
  expect(
    format({
      ...chore,
      chore: { day: "2026-12-20", partOfDay: "morning", dueAt: null },
    }).map(reminderTimingLabel),
  ).toEqual(["Morning Dec 20, 2026"]);
  expect(
    format({
      ...chore,
      chore: { day: "2026-12-20", partOfDay: null, dueAt: "2026-12-20T23:30:00Z" },
    }).map(reminderTimingLabel),
  ).toEqual(["Due Dec 20, 2026 at 3:30 PM PST"]);

  const timed = (partOfDay: "morning" | "evening") =>
    format({
      ...chore,
      chore: { day: "2026-12-20", partOfDay, dueAt: "2026-12-20T16:00:00Z" },
    }).map(reminderTimingLabel);

  expect(timed("morning")).toEqual(["Morning · Due Dec 20, 2026 at 8:00 AM PST"]);
  expect(timed("evening")).toEqual(["Evening · Due Dec 20, 2026 at 8:00 AM PST"]);
});

it("distinguishes repeated local times on a fall-back day and starts within the same minute", () => {
  const start = (expiresAt: string) => format({ ...base, expiresAt }).map(reminderTimingLabel);

  expect(start("2026-11-01T08:30:00Z")).toEqual(["Starts Nov 1, 2026 at 1:30 AM PDT"]);
  expect(start("2026-11-01T09:30:00Z")).toEqual(["Starts Nov 1, 2026 at 1:30 AM PST"]);
  expect(start("2026-11-01T09:30:30Z")).toEqual(["Starts Nov 1, 2026 at 1:30:30 AM PST"]);
});
