import { Result } from "effect";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  MAX_OCCURRENCES,
  OccurrenceLimitExceeded,
  RecurrenceError,
  expand,
  expandDates,
} from "../src/index.ts";
import type { Occurrence, Override } from "../src/index.ts";
import { date, event, floating, utc, zoned } from "../src/testing.ts";
import { instant } from "../src/time.ts";

const la = "America/Los_Angeles";

const jan = Temporal.Instant.from("2026-01-01T00:00:00Z");

const january = { from: "2026-01-01T00:00Z", to: "2026-02-01T00:00Z", timeZone: "UTC" };

const inZone = (value: string) => zoned(value, la);

function occurrenceIds(occurrences: ReadonlyArray<Occurrence>): string[] {
  return occurrences.map(({ id }) => id);
}

describe("recurrence expansion", () => {
  it("keeps the source wall-clock schedule when March 8 skips 02:30", () => {
    const series = event({
      start: inZone("2026-03-07T02:30:00"),
      rrule: { freq: "DAILY", count: 3 },
      duration: "PT30M",
    });

    const out = Result.getOrThrow(
      expandDates(series, [], {
        from: "2026-03-07",
        to: "2026-03-10",
        timeZone: la,
      }),
    );

    expect(out.map(({ recurrenceId }) => recurrenceId.value)).toEqual([
      "2026-03-07T02:30:00",
      "2026-03-08T02:30:00",
      "2026-03-09T02:30:00",
    ]);
    expect(out.map(({ start }) => start.value)).toEqual([
      "2026-03-07T02:30:00",
      "2026-03-08T03:30:00",
      "2026-03-09T02:30:00",
    ]);
    expect(out.map(({ start }) => instant(start, la).toString())).toEqual([
      "2026-03-07T10:30:00Z",
      "2026-03-08T10:30:00Z",
      "2026-03-09T09:30:00Z",
    ]);

    const excluded = Result.getOrThrow(
      expand({ ...series, exdates: [utc("2026-03-08T10:30:00Z")] }, [], {
        from: "2026-03-08T10:29Z",
        to: "2026-03-08T10:31Z",
        timeZone: la,
      }),
    );

    expect(excluded).toEqual([]);
  });

  it("gives distinct identities to gap and post-gap starts that resolve to the same instant", () => {
    const series = event({
      start: inZone("2026-03-08T01:30:00"),
      rrule: { freq: "HOURLY", count: 4 },
      duration: "PT10M",
    });

    const out = Result.getOrThrow(
      expand(series, [], {
        from: "2026-03-08T10:30Z",
        to: "2026-03-08T10:32Z",
        timeZone: la,
      }),
    );

    expect(out.map(({ recurrenceId }) => recurrenceId.value).sort()).toEqual([
      "2026-03-08T02:30:00",
      "2026-03-08T03:30:00",
    ]);
    expect(new Set(occurrenceIds(out)).size).toBe(2);
  });

  it("uses the earlier 01:30 offset on November 1 and preserves exact duration across the fold", () => {
    const series = event({
      start: inZone("2026-10-31T01:30:00"),
      duration: "PT1H",
      rrule: { freq: "DAILY", count: 3 },
    });

    const out = Result.getOrThrow(
      expandDates(series, [], {
        from: "2026-10-31",
        to: "2026-11-03",
        timeZone: la,
      }),
    );

    expect(out.map(({ start }) => instant(start, la).toString())).toEqual([
      "2026-10-31T08:30:00Z",
      "2026-11-01T08:30:00Z",
      "2026-11-02T09:30:00Z",
    ]);
    expect(out[1]).toMatchObject({
      startInstant: "2026-11-01T08:30:00Z",
      endInstant: "2026-11-01T09:30:00Z",
      end: utc("2026-11-01T09:30:00Z"),
    });
  });

  it.each([
    {
      zone: "Europe/London",
      start: "2026-03-28T09:00:00",
      days: ["2026-03-28", "2026-03-29", "2026-03-30"],
      instants: ["2026-03-28T09:00:00Z", "2026-03-29T08:00:00Z"],
    },
    {
      zone: "Australia/Sydney",
      start: "2026-10-03T09:00:00",
      days: ["2026-10-02", "2026-10-04", "2026-10-05"],
      instants: ["2026-10-02T23:00:00Z", "2026-10-03T22:00:00Z"],
    },
  ])(
    "keeps local time in $zone with a New York query window",
    ({ zone, start, days, instants }) => {
      const series = event({ start: zoned(start, zone), rrule: { freq: "DAILY", count: 2 } });

      const out = Result.getOrThrow(
        expandDates(series, [], {
          from: days[0] ?? "",
          to: days[2] ?? "",
          timeZone: "America/New_York",
        }),
      );

      expect(out.map(({ start: at }) => at.value)).toEqual([start, `${days[1]}T09:00:00`]);
      expect(out.map(({ start: at }) => instant(at, zone).toString())).toEqual(instants);
    },
  );

  it("compares UTC UNTIL against resolved instants and treats DATE UNTIL as inclusive", () => {
    const timed = event({
      start: inZone("2026-03-07T09:00:00"),
      rrule: { freq: "DAILY", until: utc("2026-03-08T16:00:00Z") },
    });

    const allDay = event({
      start: date("2026-03-07"),
      rrule: { freq: "DAILY", until: date("2026-03-08") },
    });

    const range = { from: "2026-03-07", to: "2026-03-11", timeZone: la };
    expect(
      Result.getOrThrow(expandDates(timed, [], range)).map(({ start }) => start.value),
    ).toEqual(["2026-03-07T09:00:00", "2026-03-08T09:00:00"]);
    expect(Result.getOrThrow(expandDates(allDay, [], range)).map(({ end }) => end.value)).toEqual([
      "2026-03-08",
      "2026-03-09",
    ]);
  });

  it("reads floating starts in the query zone and includes events already in progress", () => {
    const series = event({ start: floating("2026-01-02T23:00:00"), duration: "PT2H" });

    const out = Result.getOrThrow(
      expandDates(series, [], {
        from: "2026-01-03",
        to: "2026-01-04",
        timeZone: "Asia/Tokyo",
      }),
    );

    expect(out.map(({ start, end }) => [start.value, end.value])).toEqual([
      ["2026-01-02T23:00:00", "2026-01-03T01:00:00"],
    ]);
  });

  it("includes moved-in overrides, removes moved-out overrides, and matches zoned and UTC exceptions", () => {
    const series = event({
      start: inZone("2026-01-01T09:00:00"),
      duration: "PT1H",
      rrule: { freq: "DAILY", count: 7 },
      rdates: [inZone("2026-01-09T09:00:00"), utc("2026-01-03T17:00:00Z")],
      exdates: [utc("2026-01-05T17:00:00Z")],
    });

    const overrides = [
      {
        recurrenceId: utc("2026-01-01T17:00:00Z"),
        cancelled: false,
        patch: { start: inZone("2026-01-04T16:00:00"), title: "Moved in" },
      },
      {
        recurrenceId: utc("2026-01-04T17:00:00Z"),
        cancelled: false,
        patch: { start: inZone("2026-01-08T20:00:00") },
      },
      { recurrenceId: inZone("2026-01-06T09:00:00"), cancelled: true },
    ];

    const range = { from: "2026-01-03", to: "2026-01-07", timeZone: la };
    const out = Result.getOrThrow(expandDates(series, overrides, range));
    const all = Result.getOrThrow(expand(series, overrides, january));

    expect(out.map(({ start }) => start.value)).toEqual([
      "2026-01-03T09:00:00",
      "2026-01-04T16:00:00",
    ]);
    expect(out[1]?.event.title).toBe("Moved in");
    expect(out[1]?.recurrenceId).toEqual(series.start);
    expect(out[1]?.id).toBe(
      all.find(({ overridden, event: details }) => overridden && details.title === "Moved in")?.id,
    );
  });

  it("expands unmatched overrides using patched times or the original slot and series duration", () => {
    const series = event({
      start: utc("2026-01-01T09:00:00Z"),
      duration: "PT1H",
      rrule: { freq: "DAILY", count: 2 },
      exdates: [utc("2026-01-06T09:00:00Z")],
    });

    const movedId = utc("2025-12-01T09:00:00Z");
    const unchangedId = utc("2026-01-04T09:00:00Z");
    const movedStart = utc("2026-01-03T14:00:00Z");
    const movedEnd = utc("2026-01-03T16:00:00Z");

    const overrides: Override[] = [
      { recurrenceId: movedId, cancelled: false, patch: { start: movedStart, end: movedEnd } },
      { recurrenceId: unchangedId, cancelled: false, patch: { title: "Retained" } },
      { recurrenceId: utc("2026-01-05T09:00:00Z"), cancelled: true },
      { recurrenceId: utc("2026-01-06T09:00:00Z"), cancelled: false },
      {
        recurrenceId: utc("2026-01-07T09:00:00Z"),
        cancelled: false,
        patch: { status: "cancelled" },
      },
      { recurrenceId: utc("2026-01-08T09:00:00Z"), cancelled: false, patch: { start: movedId } },
    ];

    const range = { ...january, from: "2026-01-03T15:00Z" };
    const out = Result.getOrThrow(expand(series, overrides, range));

    expect(out).toMatchObject([
      {
        id: JSON.stringify([series.uid, `instant:${movedId.value}`]),
        recurrenceId: movedId,
        start: movedStart,
        end: movedEnd,
        overridden: true,
      },
      {
        id: JSON.stringify([series.uid, `instant:${unchangedId.value}`]),
        recurrenceId: unchangedId,
        start: unchangedId,
        end: utc("2026-01-04T10:00:00Z"),
        overridden: true,
        event: { title: "Retained" },
      },
    ]);
  });

  it("returns typed failures for invalid range input and rethrows defects", () => {
    expect(expand(event(), [], { ...january, from: "invalid" })).toMatchObject({
      failure: expect.any(RecurrenceError),
    });
    expect(
      expandDates(event(), [], {
        from: "2026-01-01",
        to: "2026-02-01",
        timeZone: "Invalid/Zone",
      }),
    ).toMatchObject({ failure: expect.any(RecurrenceError) });
    expect(
      expandDates(event(), [], {
        from: "2026-02-30",
        to: "2026-03-01",
        timeZone: la,
      }),
    ).toMatchObject({ failure: expect.any(RecurrenceError) });

    const defect = new RangeError("unexpected event access");

    const series = {
      ...event(),
      get duration(): string {
        throw defect;
      },
    };

    expect(() => expand(series, [], january)).toThrow(defect);
  });

  it("seeks into long-running rules and gives typed failures above the range cap", () => {
    const series = event({ start: utc("1900-01-01T09:00:00Z"), rrule: { freq: "DAILY" } });
    const out = Result.getOrThrow(expand(series, [], january));
    expect(out).toHaveLength(31);
    expect(expand(series, [], { ...january, limit: 3 })).toEqual(
      Result.fail(new OccurrenceLimitExceeded({ limit: 3 })),
    );
    expect(
      expand(
        {
          ...series,
          start: utc("2026-01-01T00:00:00Z"),
          rrule: { freq: "MINUTELY" },
        },
        [],
        january,
      ),
    ).toEqual(Result.fail(new OccurrenceLimitExceeded({ limit: MAX_OCCURRENCES })));
  });

  it("keeps interval windows sorted, overlapping, unique, and composable", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 1, max: 96 }),
        fc.integer({ min: 1, max: 96 }),
        fc.integer({ min: 0, max: 36 }),
        (interval, startHour, width, duration) => {
          const series = event({
            rrule: { freq: "HOURLY", interval, count: 30 },
            duration: `PT${duration}H`,
          });

          const a = jan.add({ hours: startHour });
          const b = a.add({ hours: width });
          const c = b.add({ hours: width });
          const ab = Result.getOrThrow(expand(series, [], { from: a, to: b, timeZone: "UTC" }));
          const bc = Result.getOrThrow(expand(series, [], { from: b, to: c, timeZone: "UTC" }));
          const ac = Result.getOrThrow(expand(series, [], { from: a, to: c, timeZone: "UTC" }));
          const sorted = ac.map(({ start }) => instant(start, "UTC").epochMilliseconds);

          expect(sorted).toEqual(sorted.toSorted((x, y) => x - y));
          expect(new Set(occurrenceIds(ac)).size).toBe(ac.length);
          expect(new Set([...occurrenceIds(ab), ...occurrenceIds(bc)])).toEqual(
            new Set(occurrenceIds(ac)),
          );

          for (const item of ac) {
            const start = instant(item.start, "UTC");
            const end = instant(item.end, "UTC");

            expect(Temporal.Instant.compare(start, c)).toBeLessThan(0);
            expect(Temporal.Instant.compare(end, a)).toBeGreaterThanOrEqual(duration === 0 ? 0 : 1);
          }
        },
      ),
    );
  });

  it("preserves the local time of daily series across DST in both hemispheres", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(
          { zone: la, from: "2026-03-02", to: "2026-03-18" },
          { zone: la, from: "2026-10-25", to: "2026-11-10" },
          { zone: "Europe/London", from: "2026-03-20", to: "2026-04-06" },
          { zone: "Australia/Sydney", from: "2026-09-27", to: "2026-10-12" },
        ),
        fc.integer({ min: 4, max: 23 }),
        fc.integer({ min: 0, max: 59 }),
        ({ zone, from, to }, hour, minute) => {
          const time = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00`;

          const series = event({
            start: zoned(`${from}T${time}`, zone),
            duration: "PT30M",
            rrule: { freq: "DAILY" },
          });

          const out = Result.getOrThrow(expandDates(series, [], { from, to, timeZone: zone }));

          expect(out.length).toBeGreaterThan(10);
          expect(out.every(({ start }) => start.value.endsWith(time))).toBe(true);
          expect(
            new Set(out.map(({ start }) => instant(start, zone).toZonedDateTimeISO(zone).offset))
              .size,
          ).toBe(2);
        },
      ),
    );
  });
});
