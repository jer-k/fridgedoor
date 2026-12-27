import { expect, it } from "@effect/vitest";
import { expandDates } from "@fridgedoor/calendar";
import { DateValue, UtcValue, ZonedValue, type Event } from "@fridgedoor/calendar/model";
import {
  allocateAppEventUid,
  isAppEventUid,
  isEditableEvent,
  isEditableSeries,
  isEligibleForLocalEditor,
  type StoredEvent,
} from "@fridgedoor/domain/calendar";
import { Result } from "effect";
import { buildEvent, existingEventDraft, newEventDraft } from "../../src/calendar/event-draft.ts";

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

it("rejects skipped and repeated wall times when creating a repeat", () => {
  const initial = {
    ...newEventDraft("2026-03-08", "family"),
    title: "Breakfast",
    repeat: "DAILY",
  } as const;

  expect(buildEvent({ ...initial, startTime: "02:30" }, "plan", undefined, initial, zone)).toEqual(
    Result.fail("The start time does not exist in America/Los_Angeles. Choose another time."),
  );

  const fall = { ...initial, startDate: "2026-11-01", endDate: "2026-11-01", startTime: "01:30" };
  expect(buildEvent(fall, "plan", undefined, fall, zone)).toEqual(
    Result.fail("The start time occurs twice in America/Los_Angeles. Choose another time."),
  );

  expect(
    buildEvent(
      { ...initial, startTime: "01:30", endTime: "02:30" },
      "plan",
      undefined,
      initial,
      zone,
    ),
  ).toEqual(
    Result.fail("The end time does not exist in America/Los_Angeles. Choose another time."),
  );

  const valid = { ...initial, startTime: "01:30", endTime: "03:30" };
  expect(Result.getOrThrow(buildEvent(valid, "plan", undefined, initial, zone))).toMatchObject({
    start: ZonedValue.make({ value: "2026-03-08T01:30:00", timeZone: zone }),
    end: ZonedValue.make({ value: "2026-03-08T03:30:00", timeZone: zone }),
  });
});

it.each([
  ["2026-03-01", "2026-03-09", "2026-03-08", "2026-03-01T17:00:00Z", "2026-03-08T16:00:00Z"],
  ["2026-10-25", "2026-11-02", "2026-11-01", "2026-10-25T16:00:00Z", "2026-11-01T17:00:00Z"],
] as const)(
  "retains the Sunday wall time for weekly repeats starting on %s",
  (day, to, nextDay, firstInstant, nextInstant) => {
    const draft = {
      ...newEventDraft(day, "family"),
      title: "Breakfast",
      repeat: "WEEKLY",
    } as const;

    const event = Result.getOrThrow(buildEvent(draft, "plan", undefined, draft, zone));

    const occurrences = Result.getOrThrow(
      expandDates(event, [], { from: day, to, timeZone: "UTC" }),
    );

    expect(event.rrule).toEqual({ freq: "WEEKLY" });
    expect(occurrences.map(({ start }) => start)).toEqual(
      [day, nextDay].map((date) => ZonedValue.make({ value: `${date}T09:00:00`, timeZone: zone })),
    );
    expect(occurrences).toMatchObject([
      { startInstant: firstInstant },
      { startInstant: nextInstant },
    ]);
    expect(occurrences.map(({ end }) => end.value)).toEqual([
      `${day}T10:00:00`,
      `${nextDay}T10:00:00`,
    ]);
  },
);

it.each([
  ["DAILY", "2026-04-02", "2026-04-04", ["2026-04-02", "2026-04-03"]],
  ["YEARLY", "2024-02-29", "2028-03-01", ["2024-02-29", "2028-02-29"]],
] as const)("expands the %s preset from the start date", (repeat, from, to, expected) => {
  const draft = { ...newEventDraft(from, "family"), title: "Sale", allDay: true, repeat };
  const event = Result.getOrThrow(buildEvent(draft, "sale", undefined, draft, zone));
  const occurrences = Result.getOrThrow(expandDates(event, [], { from, to, timeZone: zone }));

  expect(event.rrule).toEqual({ freq: repeat });
  expect(occurrences.map(({ start }) => start.value)).toEqual(expected);
});

it("skips months without the start date and retains the all-day duration", () => {
  const draft = {
    ...newEventDraft("2026-01-31", "family"),
    title: "Sale",
    allDay: true,
    endDate: "2026-02-01",
    repeat: "MONTHLY",
  } as const;

  const event = Result.getOrThrow(buildEvent(draft, "sale", undefined, draft, zone));

  const occurrences = Result.getOrThrow(
    expandDates(event, [], { from: "2026-01-31", to: "2026-05-01", timeZone: zone }),
  );

  expect(event.rrule).toEqual({ freq: "MONTHLY" });
  expect(event.end).toEqual(DateValue.make({ value: "2026-02-02" }));
  expect(occurrences.map(({ start, end }) => [start.value, end.value])).toEqual([
    ["2026-01-31", "2026-02-02"],
    ["2026-03-31", "2026-04-02"],
  ]);
});

it("uses an inclusive last day in the draft and an exclusive end date on the wire", () => {
  const initial = { ...newEventDraft("2026-03-08", "family"), allDay: true, title: "Plant sale" };
  const allDay = Result.getOrThrow(buildEvent(initial, "sale", undefined, initial, zone));

  expect(allDay.start).toEqual(DateValue.make({ value: "2026-03-08" }));
  expect(allDay.end).toEqual(DateValue.make({ value: "2026-03-09" }));
  expect(allDay.rrule).toBeUndefined();
  expect(existingEventDraft(stored(allDay), zone)).toEqual(initial);
  expect(
    buildEvent({ ...initial, endDate: "2026-03-07" }, "sale", undefined, initial, zone),
  ).toEqual(Result.fail("The last day must be on or after the start date."));
});

it("preserves second precision, the original duration and other details on title-only edits", () => {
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

it("adds optional location and multiline notes when creating an event", () => {
  const initial = newEventDraft("2026-03-08", "family");

  const draft = {
    ...initial,
    title: "Breakfast",
    location: "Garden",
    description: "Bring a picnic\n\nPack water",
  };

  expect(Result.getOrThrow(buildEvent(draft, "plan", undefined, initial, zone))).toMatchObject({
    location: draft.location,
    description: draft.description,
  });

  const blank = { ...draft, location: " ", description: "\n " };
  const created = Result.getOrThrow(buildEvent(blank, "plan", undefined, initial, zone));

  expect(created).not.toHaveProperty("location");
  expect(created).not.toHaveProperty("description");
});

it("clears location while preserving untouched notes and the stored time representation", () => {
  const original = {
    ...event,
    title: " Breakfast ",
    location: "Garden\r\nRoom 4",
    description: " Picnic\r\n\r\nPack water ",
  };

  const initial = existingEventDraft(stored(original), zone);
  const { location: _location, ...withoutLocation } = original;

  expect(initial).toMatchObject({
    location: "Garden Room 4",
    description: " Picnic\n\nPack water ",
  });
  expect(
    Result.getOrThrow(buildEvent({ ...initial, location: "" }, "plan", original, initial, zone)),
  ).toEqual(withoutLocation);

  const rescheduled = { ...initial, description: "\n ", endTime: "05:00" };
  const changed = Result.getOrThrow(buildEvent(rescheduled, "plan", original, initial, zone));

  expect(changed).not.toHaveProperty("description");
  expect(changed).toMatchObject({
    location: original.location,
    start,
    categories: original.categories,
  });
});

it("recognizes only UIDs in the app's UUID v4 namespace", () => {
  const uuid = "abcd1234-1234-4abc-9abc-123456789abc";
  expect(isAppEventUid(allocateAppEventUid())).toBe(true);
  expect(isAppEventUid(`fridgedoor-${uuid}`)).toBe(true);
  expect(isAppEventUid(uuid)).toBe(false);
  expect(isAppEventUid(`other-${uuid}`)).toBe(false);
  expect(isAppEventUid("fridgedoor-abcd1234-1234-5abc-9abc-123456789abc")).toBe(false);
  expect(isAppEventUid("fridgedoor-abcd1234-1234-4abc-7abc-123456789abc")).toBe(false);
  expect(isAppEventUid(`fridgedoor-${uuid}-extra`)).toBe(false);
});

it("excludes a stamped series even when its UID and rule match the editor's convention", () => {
  const series = {
    ...event,
    uid: "fridgedoor-abcd1234-1234-4abc-9abc-123456789abc",
    rrule: { freq: "WEEKLY" },
  } as const;

  expect(isEditableSeries(stored(series))).toBe(true);
  expect(isEligibleForLocalEditor(series)).toBe(true);
  const exception = { recurrenceId: start, cancelled: false, patch: { title: "Practice" } };
  const local = { ...stored(series), value: { event: series, overrides: [exception] } };
  expect(isEditableSeries(local)).toBe(true);
  const imported = { ...exception, patch: { ...exception.patch, dtstamp: "2026-03-08T09:00:00Z" } };
  expect(isEditableSeries({ ...local, value: { event: series, overrides: [imported] } })).toBe(
    false,
  );
  expect(isEligibleForLocalEditor({ ...series, dtstamp: "2026-03-08T09:00:00Z" })).toBe(false);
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
