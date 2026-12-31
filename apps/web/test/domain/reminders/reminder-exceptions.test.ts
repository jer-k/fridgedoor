import { EventReminderException } from "@fridgedoor/domain/calendar";
import {
  ReminderOptions,
  ReminderSettingsWrite,
  defaultReminderQuietExceptions,
} from "@fridgedoor/domain/reminders";
import { expect, it } from "@effect/vitest";
import { Schema } from "effect";

const legacy = {
  enabled: true,
  eventLeadMinutes: 15,
  departures: true,
  chores: false,
  quietHours: { start: "22:00", end: "07:00" },
};

it("defaults legacy saved options and validates a complete set of type exceptions", () => {
  expect(Schema.decodeSync(ReminderOptions)(legacy)).toEqual({
    ...legacy,
    quietExceptions: defaultReminderQuietExceptions,
  });
  const valid = Schema.is(ReminderSettingsWrite);
  expect(valid({ ...legacy, version: 1 })).toBe(true);
  expect(valid({ ...legacy, version: 1, quietExceptions: { event: true } })).toBe(false);
});

it("requires an explicit exception flag and both revisions for event writes", () => {
  const valid = Schema.is(EventReminderException);
  expect(valid({ allowed: false, version: null, eventVersion: "event-revision" })).toBe(true);
  expect(valid({ allowed: true, version: null })).toBe(false);
  expect(valid({ allowed: "true", version: null, eventVersion: "event-revision" })).toBe(false);
});
