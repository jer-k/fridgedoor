import { Result } from "effect";
import fc from "fast-check";
import { assert, expect, it } from "vitest";
import {
  expandDates,
  instant,
  isMovableCalendar,
  moveOccurrence,
  moveOccurrenceTimes,
  recurrenceKey,
} from "../src/index.ts";
import { date, event, utc, zoned } from "../src/testing.ts";

const zone = "America/Los_Angeles";

const options = { timeZone: zone };

const year = { ...options, from: "2026-01-01", to: "2027-01-01" };

const firstOccurrence = (master: ReturnType<typeof event>) => {
  const [first] = Result.getOrThrow(expandDates(master, [], year));
  assert.isDefined(first);

  return first;
};

it("keeps the grid's start clock, the dropped date and elapsed duration for events in any zone", () => {
  const transition = fc.constantFrom(
    { zone, day: "2026-03-08" },
    { zone, day: "2026-11-01" },
    { zone: "Europe/Paris", day: "2026-03-29" },
    { zone: "Australia/Lord_Howe", day: "2026-04-05" },
    { zone: "Asia/Kathmandu", day: "2026-06-01" },
  );

  fc.assert(
    fc.property(
      transition,
      fc.integer({ min: 0, max: 59 }),
      fc.integer({ min: 0, max: 720 }),
      ({ zone: eventZone, day }, minute, duration) => {
        const time = `00:${String(minute).padStart(2, "0")}:00`;
        const start = zoned(`2026-01-15T${time}`, eventZone);
        const occurrence = firstOccurrence(event({ start, duration: `PT${duration}M` }));
        assert("startInstant" in occurrence);
        const shown = Temporal.Instant.from(occurrence.startInstant).toZonedDateTimeISO(zone);
        const moved = moveOccurrenceTimes(occurrence, { kind: "date", day }, options);
        const at = instant(moved.start, zone);

        expect(moved.start._tag).toBe(start._tag);
        expect(at.toZonedDateTimeISO(zone).toPlainDateTime().toString()).toBe(
          `${day}T${shown.toPlainTime().toString()}`,
        );
        expect(at.until(instant(moved.end, zone)).total("minutes")).toBe(duration);
      },
    ),
  );
});

it("lands a UTC event on the dropped date in the grid's zone", () => {
  const first = firstOccurrence(event({ start: utc("2026-06-01T02:00:00Z"), duration: "PT1H" }));

  const move = moveOccurrenceTimes(first, { kind: "date", day: "2026-06-10" }, options);

  expect(move).toEqual({
    start: utc("2026-06-11T02:00:00Z"),
    end: utc("2026-06-11T03:00:00Z"),
  });

  const [moved] = Result.getOrThrow(
    expandDates(event({ start: move.start, end: move.end }), [], year),
  );

  assert(moved !== undefined && "startInstant" in moved);
  expect(
    Temporal.Instant.from(moved.startInstant).toZonedDateTimeISO(zone).toPlainDate().toString(),
  ).toBe("2026-06-10");

  const paris = moveOccurrenceTimes(
    first,
    { kind: "date", day: "2026-06-10", timeZone: "Europe/Paris" },
    options,
  );

  expect(paris.start).toEqual(utc("2026-06-10T02:00:00Z"));
});

it("uses the grid's zone and slot boundaries, including gaps and both sides of a fold", () => {
  const first = firstOccurrence(
    event({
      start: zoned("2026-01-01T02:15:00", zone),
      duration: "PT90M",
    }),
  );

  const dateMove = moveOccurrenceTimes(first, { kind: "date", day: "2026-03-08" }, options);
  expect(dateMove.start).toEqual(zoned("2026-03-08T03:15:00", zone));

  const gap = moveOccurrenceTimes(
    first,
    {
      kind: "slot",
      day: "2026-03-08",
      minutes: 145,
      slotMinutes: 15,
    },
    options,
  );

  expect(gap.start).toEqual(zoned("2026-03-08T03:00:00", zone));
  expect(gap.end).toEqual(zoned("2026-03-08T04:30:00", zone));

  const fold = moveOccurrenceTimes(
    first,
    {
      kind: "slot",
      day: "2026-11-01",
      minutes: 67,
      slotMinutes: 30,
    },
    options,
  );

  expect(instant(fold.start, zone).toString()).toBe("2026-11-01T08:00:00Z");
  expect(fold.end).toEqual(utc("2026-11-01T09:30:00Z"));

  const differentZone = moveOccurrenceTimes(
    first,
    {
      kind: "slot",
      day: "2026-06-01",
      minutes: 9 * 60 + 14,
      slotMinutes: 15,
      timeZone: "Europe/Paris",
    },
    options,
  );

  expect(differentZone.start).toEqual(zoned("2026-06-01T00:00:00", zone));
});

it("accepts the event zone when the expanded start is represented in UTC", () => {
  const first = firstOccurrence(event({ start: utc("2026-11-01T09:30:00Z"), duration: "PT1H" }));

  const move = moveOccurrenceTimes(
    first,
    { kind: "date", day: "2026-11-02" },
    {
      ...options,
      eventTimeZone: zone,
    },
  );

  expect(move.start).toEqual(zoned("2026-11-02T01:30:00", zone));
  expect(move.end).toEqual(zoned("2026-11-02T02:30:00", zone));
});

it("preserves date spans and defines conversions between dates and timed slots", () => {
  const allDay = firstOccurrence(event({ start: date("2026-01-01"), end: date("2026-01-03") }));
  expect(moveOccurrenceTimes(allDay, { kind: "date", day: "2026-03-07" }, options)).toEqual({
    start: date("2026-03-07"),
    end: date("2026-03-09"),
  });

  const timed = moveOccurrenceTimes(
    allDay,
    {
      kind: "slot",
      day: "2026-03-07",
      minutes: 600,
      slotMinutes: 30,
    },
    options,
  );

  expect(timed.start).toEqual(zoned("2026-03-07T10:00:00", zone));
  expect(timed.end).toEqual(zoned("2026-03-09T11:00:00", zone));

  const first = firstOccurrence(event({ duration: "PT25H" }));
  expect(moveOccurrenceTimes(first, { kind: "all-day", day: "2026-03-07" }, options)).toEqual({
    start: date("2026-03-07"),
    end: date("2026-03-09"),
  });

  const instantEvent = firstOccurrence(event());
  expect(
    moveOccurrenceTimes(instantEvent, { kind: "all-day", day: "2026-03-07" }, options).end,
  ).toEqual(date("2026-03-08"));
});

it("updates one-off masters and saves recurring moves as overrides at the original recurrence key", () => {
  const master = event({ duration: "PT1H" });
  const target = { kind: "all-day", day: "2026-01-04" } as const;
  const first = firstOccurrence(master);
  const standalone = Result.getOrThrow(moveOccurrence(master, [], first, target, options));
  expect(standalone.event.start).toEqual(date("2026-01-04"));
  expect(standalone.event.end).toEqual(date("2026-01-05"));
  expect(standalone.event.duration).toBeUndefined();
  expect(standalone.overrides).toEqual([]);

  const series = { ...master, rrule: { freq: "DAILY", count: 2 } } as const;
  const moved = Result.getOrThrow(moveOccurrence(series, [], first, target, options));
  expect(moved.event).toBe(series);
  expect(moved.overrides).toEqual([
    {
      recurrenceId: first.recurrenceId,
      cancelled: false,
      patch: { start: date("2026-01-04"), end: date("2026-01-05") },
    },
  ]);

  const [unchanged, detached] = Result.getOrThrow(expandDates(moved.event, moved.overrides, year));
  expect(unchanged?.start.value).toBe("2026-01-02T09:00:00Z");
  expect(detached?.id).toBe(first.id);
  assert.isDefined(detached);
  expect(recurrenceKey(detached.recurrenceId)).toBe(recurrenceKey(first.recurrenceId));
  expect(detached.start.value).toBe("2026-01-04");
});

it("treats subscribed sources as read-only", () => {
  expect(["ics", "google", "caldav"].map(isMovableCalendar)).toEqual([false, false, false]);
  expect(isMovableCalendar("local")).toBe(true);
  expect(isMovableCalendar()).toBe(true);
});
