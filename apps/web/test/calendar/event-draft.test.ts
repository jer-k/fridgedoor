import { expect, it } from "@effect/vitest";
import { DateValue, UtcValue, ZonedValue, type Event } from "@fridgedoor/calendar/model";
import type { StoredEvent } from "@fridgedoor/domain/calendar";
import { Result } from "effect";
import {
  buildEvent,
  existingEventDraft,
  isEditableEvent,
  newEventDraft,
} from "../../src/calendar/event-draft.ts";

const zone = "America/Los_Angeles";

const start = UtcValue.make({ value: "2026-03-08T09:30:45Z" });

const event: Event = {
  uid: "plan",
  calendarId: "family",
  title: "Breakfast",
  start,
  duration: "PT2H",
  description: "Bring a picnic",
  location: "Garden",
  categories: ["family"],
  sequence: 3,
};

const stored = (event: Event): typeof StoredEvent.Type => ({
  value: { event, overrides: [] },
  version: "first",
});

it("rejects skipped and repeated wall times and resolves valid times across a DST change", () => {
  const initial = { ...newEventDraft("2026-03-08", "family"), title: "Breakfast" };
  expect(buildEvent({ ...initial, startTime: "02:30" }, "plan", undefined, initial, zone)).toEqual(
    Result.fail("The start time does not exist in America/Los_Angeles. Choose another time."),
  );

  const fall = { ...initial, startDate: "2026-11-01", endDate: "2026-11-01", startTime: "01:30" };
  expect(buildEvent(fall, "plan", undefined, fall, zone)).toEqual(
    Result.fail("The start time occurs twice in America/Los_Angeles. Choose another time."),
  );

  const valid = { ...initial, startTime: "01:30", endTime: "03:30" };
  expect(Result.getOrThrow(buildEvent(valid, "plan", undefined, initial, zone))).toMatchObject({
    start: ZonedValue.make({ value: "2026-03-08T01:30:00", timeZone: zone }),
    end: ZonedValue.make({ value: "2026-03-08T03:30:00", timeZone: zone }),
  });
});

it("uses an inclusive last day in the draft and an exclusive end date on the wire", () => {
  const initial = { ...newEventDraft("2026-03-08", "family"), allDay: true, title: "Plant sale" };
  const allDay = Result.getOrThrow(buildEvent(initial, "sale", undefined, initial, zone));

  expect(allDay.start).toEqual(DateValue.make({ value: "2026-03-08" }));
  expect(allDay.end).toEqual(DateValue.make({ value: "2026-03-09" }));
  expect(existingEventDraft(stored(allDay), zone)).toEqual(initial);
  expect(
    buildEvent({ ...initial, endDate: "2026-03-07" }, "sale", undefined, initial, zone),
  ).toEqual(Result.fail("The last day must be on or after the start date."));
});

it("preserves second precision, the original duration and unsupported fields on title-only edits", () => {
  const initial = existingEventDraft(stored(event), zone);

  expect(initial).toMatchObject({ startTime: "01:30:45", endTime: "04:30:45" });
  expect(
    Result.getOrThrow(buildEvent({ ...initial, title: "Brunch" }, "plan", event, initial, zone)),
  ).toEqual({
    ...event,
    title: "Brunch",
  });

  const changed = Result.getOrThrow(
    buildEvent({ ...initial, endTime: "05:00" }, "plan", event, initial, zone),
  );

  expect(changed).toMatchObject({
    description: event.description,
    location: event.location,
    sequence: event.sequence,
    start,
    end: UtcValue.make({ value: "2026-03-08T12:00:00Z" }),
  });
  expect(changed.duration).toBeUndefined();
});

it("keeps recurring, detached, stamped and cancelled events read-only", () => {
  expect(isEditableEvent(stored(event))).toBe(true);

  for (const patch of [
    { rrule: { freq: "DAILY" } },
    { rdates: [start] },
    { exdates: [start] },
    { dtstamp: "1970-01-01T00:00:00Z" },
    { dtstamp: "2026-03-08T09:00:00Z" },
    { status: "cancelled" },
    { provider: { source: "google" } },
    { extra: { properties: [["recurrence-id", {}, "date-time", "2026-03-08T09:30:45Z"]] } },
  ] as const) {
    expect(isEditableEvent(stored({ ...event, ...patch }))).toBe(false);
  }

  const series = stored(event);
  expect(
    isEditableEvent({
      ...series,
      value: { event, overrides: [{ recurrenceId: start, cancelled: true }] },
    }),
  ).toBe(false);
});
