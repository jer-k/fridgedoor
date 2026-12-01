import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  agendaGroups,
  allDayLanes,
  dayColumns,
  dayOverflow,
  monthWeeks,
  nowPosition,
} from "../src/layout.ts";
import type { Occurrence } from "../src/model.ts";
import { date, event, utc } from "../src/testing.ts";

const week = [
  "2026-01-04",
  "2026-01-05",
  "2026-01-06",
  "2026-01-07",
  "2026-01-08",
  "2026-01-09",
  "2026-01-10",
];

const jan4 = Date.parse("2026-01-04");

const dayMs = 86_400_000;

const la = "America/Los_Angeles";

function allDay(id: number, from: number, through: number): Occurrence {
  const uid = String(id);
  const start = date(new Date(jan4 + from * dayMs).toISOString().slice(0, 10));
  const end = date(new Date(jan4 + through * dayMs).toISOString().slice(0, 10));

  return {
    id: uid,
    uid,
    recurrenceId: start,
    start,
    end,
    event: event({ uid, start, end }),
    overridden: false,
  };
}

function timed(id: number, startInstant: string, endInstant: string): Occurrence {
  const uid = String(id);
  const start = utc(startInstant);
  const end = utc(endInstant);

  return {
    id: uid,
    uid,
    recurrenceId: start,
    start,
    end,
    startInstant,
    endInstant,
    event: event({ uid, start, end }),
    overridden: false,
  };
}

function jan4Minutes(minutes: number): string {
  return new Date(jan4 + minutes * 60_000).toISOString().replace(".000", "");
}

describe("monthWeeks", () => {
  it("covers the month with whole contiguous weeks and the requested first weekday", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1900, max: 2100 }),
        fc.integer({ min: 1, max: 12 }),
        fc.constantFrom<0 | 1 | 2 | 3 | 4 | 5 | 6>(0, 1, 2, 3, 4, 5, 6),
        (year, month, weekStartsOn) => {
          const first = Date.UTC(year, month - 1, 1);
          const last = Date.UTC(year, month, 1) - dayMs;
          const rows = monthWeeks(`${year}-${String(month).padStart(2, "0")}`, { weekStartsOn });
          const dates = rows.flat().map((day) => Date.parse(day));

          expect(rows.length).toBeGreaterThanOrEqual(4);
          expect(rows.length).toBeLessThanOrEqual(6);

          for (const row of rows) {
            expect(row).toHaveLength(7);
            expect(new Date(row[0] ?? "").getUTCDay()).toBe(weekStartsOn);
          }

          expect(dates).toContain(first);
          expect(dates).toContain(last);
          expect(first - (dates[0] ?? 0)).toBeLessThan(7 * dayMs);
          expect((dates.at(-1) ?? 0) - last).toBeLessThan(7 * dayMs);

          for (const [index, current] of dates.entries()) {
            const previous = dates[index - 1];

            if (previous !== undefined) expect(current - previous).toBe(dayMs);
          }
        },
      ),
    );
  });

  it("uses the locale's weekday where available", () => {
    const options = { weekStartsOn: 3, locale: "en-US" } as const;
    const locale = new Intl.Locale(options.locale);

    expect(monthWeeks("2026-01", options)[0]?.[0]).toBe(
      "getWeekInfo" in locale || "weekInfo" in locale ? "2025-12-28" : "2025-12-31",
    );
  });
});

describe("dayColumns and agendaGroups", () => {
  it("places each timed occurrence once on every date it touches, with no intersecting rectangles", () => {
    const arbitrary = fc.array(
      fc.record({
        start: fc.integer({ min: -600, max: 3400 }),
        length: fc.integer({ min: 0, max: 2200 }),
      }),
      { maxLength: 28 },
    );

    fc.assert(
      fc.property(arbitrary, (events) => {
        const occurrences = events.map(({ start, length }, id) =>
          timed(id, jan4Minutes(start), jan4Minutes(start + length)),
        );

        const groups = agendaGroups(occurrences, { from: "2026-01-04", to: "2026-01-07" }, "UTC");

        for (const [index, day] of week.slice(0, 3).entries()) {
          const from = index * 1440;
          const to = from + 1440;

          const ids = events
            .flatMap(({ start, length }, id) => {
              const matches = start < to && (length === 0 ? start >= from : start + length > from);

              return matches ? [String(id)] : [];
            })
            .sort();

          const columns = dayColumns(occurrences, day, "UTC", { minHeight: 20 });
          const items = groups.find((group) => group.day === day)?.items ?? [];

          expect(columns.map(({ occurrence }) => occurrence.id).sort()).toEqual(ids);
          expect(items.map(({ occurrence }) => occurrence.id).sort()).toEqual(ids);

          for (const [index, a] of columns.entries()) {
            expect(a.column + a.columnSpan).toBeLessThanOrEqual(a.columnCount);
            expect(a.top).toBeGreaterThanOrEqual(0);
            expect(a.top + a.height).toBeLessThanOrEqual(1440);

            for (const b of columns.slice(index + 1)) {
              if (a.top + a.height <= b.top) continue;

              expect(b.columnCount).toBe(a.columnCount);
              expect(
                a.column + a.columnSpan <= b.column || b.column + b.columnSpan <= a.column,
              ).toBe(true);
            }
          }
        }
      }),
    );
  });

  it("keeps fold rectangles in bounds and includes every timed occurrence touching the date", () => {
    const from = Date.parse("2026-11-01T07:00:00Z");
    const to = from + 1500 * 60_000;
    const day = "2026-11-01";

    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: -60, max: 1540 }), fc.nat(180)), { maxLength: 24 }),
        fc.nat(90),
        (intervals, minHeight) => {
          const instant = (minutes: number) =>
            new Date(from + minutes * 60_000).toISOString().replace(".000Z", "Z");

          const events = intervals.map(([start, length], id) =>
            timed(id, instant(start), instant(start + length)),
          );

          const expected = events
            .filter(({ start, end }) => {
              const first = Date.parse(start.value);
              const last = Date.parse(end.value);

              return first < to && (first === last ? first >= from : last > from);
            })
            .map(({ id }) => id)
            .sort();

          const rectangles = dayColumns(events, day, la, { minHeight });

          expect(rectangles.map(({ occurrence }) => occurrence.id).sort()).toEqual(expected);

          for (const [index, rectangle] of rectangles.entries()) {
            expect(rectangle.top).toBeGreaterThanOrEqual(0);
            expect(rectangle.height).toBeGreaterThanOrEqual(0);
            expect(rectangle.top + rectangle.height).toBeLessThanOrEqual(1440);

            for (const next of rectangles.slice(index + 1)) {
              if (rectangle.top + rectangle.height <= next.top || next.height === 0) continue;
              expect(
                rectangle.column + rectangle.columnSpan <= next.column ||
                  next.column + next.columnSpan <= rectangle.column,
              ).toBe(true);
            }
          }
        },
      ),
    );
  });

  it("locates now by the displayed date and wall time", () => {
    expect(nowPosition("2026-11-01T08:30:30Z", "2026-11-01", la)).toBe(90.5);
    expect(nowPosition("2026-11-01T09:30:30Z", "2026-11-01", la)).toBe(90.5);
    expect(nowPosition("2026-11-01T06:30:00Z", "2026-11-01", la)).toBeUndefined();
    expect(nowPosition("2026-03-08T10:00:00Z", "2026-03-08", la)).toBe(180);
  });

  it("expands a segment through unused columns and resets the count for a new group", () => {
    const bounds = [
      [10, 100],
      [20, 40],
      [25, 35],
      [50, 80],
      [100, 110],
    ];

    const occurrences = bounds.map(([start = 0, end = 0], id) =>
      timed(id, jan4Minutes(start), jan4Minutes(end)),
    );

    expect(
      dayColumns(occurrences, "2026-01-04", "UTC").map(({ column, columnCount, columnSpan }) => [
        column,
        columnCount,
        columnSpan,
      ]),
    ).toEqual([
      [0, 3, 1],
      [1, 3, 1],
      [2, 3, 1],
      [1, 3, 2],
      [0, 1, 1],
    ]);
  });

  it.each([
    ["2026-03-08", "2026-03-08T08:00:00Z", "2026-03-09T07:00:00Z", 1380],
    ["2026-11-01", "2026-11-01T07:00:00Z", "2026-11-02T08:00:00Z", 1440],
  ])("clips elapsed height to the wall-clock axis on %s", (day, start, end, height) => {
    expect(dayColumns([timed(0, start, end)], day, la)).toMatchObject([
      { top: 0, height, continuesBefore: false, continuesAfter: false },
    ]);
  });

  it("packs repeated Los Angeles wall times together and measures real elapsed time", () => {
    const fold = [
      timed(0, "2026-11-01T08:30:00Z", "2026-11-01T09:00:00Z"),
      timed(1, "2026-11-01T09:30:00Z", "2026-11-01T10:00:00Z"),
    ];

    expect(dayColumns(fold, "2026-11-01", la)).toMatchObject([
      { top: 90, height: 30, column: 0, columnCount: 2 },
      { top: 90, height: 30, column: 1, columnCount: 2 },
    ]);
    const crossing = timed(3, "2026-11-01T08:50:00Z", "2026-11-01T09:10:00Z");
    expect(dayColumns([crossing], "2026-11-01", la)).toMatchObject([{ top: 110, height: 20 }]);
    expect(
      dayColumns([timed(2, "2026-03-08T09:30:00Z", "2026-03-08T10:30:00Z")], "2026-03-08", la),
    ).toMatchObject([{ top: 90, height: 60 }]);
  });

  it("clips both dates when the St. John’s fold crosses midnight", () => {
    const zone = "America/St_Johns";
    const rolledBack = timed(0, "2009-11-01T03:00:00Z", "2009-11-01T03:10:00Z");
    const spanning = timed(1, "2009-11-01T02:29:00Z", "2009-11-01T03:31:00Z");

    expect(dayColumns([rolledBack], "2009-10-31", zone)).toMatchObject([
      { top: 1410, height: 10, continuesBefore: false, continuesAfter: false },
    ]);
    expect(dayColumns([rolledBack], "2009-11-01", zone)).toEqual([]);
    expect(dayColumns([spanning], "2009-10-31", zone)).toMatchObject([
      { top: 1381, height: 59, continuesBefore: true, continuesAfter: true },
      { top: 1439, height: 1, continuesBefore: false, continuesAfter: true },
    ]);
    expect(dayColumns([spanning], "2009-11-01", zone)).toMatchObject([
      { top: 0, height: 1, continuesBefore: true, continuesAfter: true },
      { top: 0, height: 1, continuesBefore: true, continuesAfter: false },
    ]);
  });

  it("splits at midnight in a zone with a fractional-hour offset and flags continuations", () => {
    const occurrences = [timed(0, "2026-01-04T18:00:00Z", "2026-01-04T19:00:00Z"), allDay(1, 0, 2)];
    const zone = "Asia/Kathmandu";

    expect(dayColumns(occurrences, "2026-01-04", zone)).toMatchObject([
      { top: 1425, height: 15, continuesAfter: true },
    ]);
    expect(dayColumns(occurrences, "2026-01-05", zone)).toMatchObject([
      { top: 0, height: 45, continuesBefore: true },
    ]);
    expect(agendaGroups(occurrences, { from: "2026-01-04", to: "2026-01-06" }, zone)).toMatchObject(
      [
        { day: "2026-01-04", items: [{ allDay: true }, { allDay: false, continuesAfter: true }] },
        { day: "2026-01-05", items: [{ allDay: true }, { allDay: false, continuesBefore: true }] },
      ],
    );
  });

  it("uses the first valid local time after a midnight gap and skips a removed date", () => {
    const saoPaulo = timed(0, "2018-11-04T03:00:00Z", "2018-11-05T02:00:00Z");

    expect(dayColumns([saoPaulo], "2018-11-04", "America/Sao_Paulo")).toMatchObject([
      { top: 60, height: 1380 },
    ]);

    const apia = timed(1, "2011-12-30T09:00:00Z", "2011-12-30T11:00:00Z");
    const range = { from: "2011-12-29", to: "2012-01-01" };

    const zone = "Pacific/Apia";
    const days = ["2011-12-29", "2011-12-30", "2011-12-31"];

    expect(dayColumns([apia], "2011-12-30", zone)).toEqual([]);
    expect(agendaGroups([apia], range, zone).map(({ day }) => day)).toEqual([
      "2011-12-29",
      "2011-12-31",
    ]);

    const lanes = allDayLanes([apia], days, zone);

    expect(lanes.items).toMatchObject([
      { column: 0, columnSpan: 1, continuesBefore: false, continuesAfter: true },
      { column: 2, columnSpan: 1, continuesBefore: true, continuesAfter: false },
    ]);
    expect(dayOverflow(lanes, 0).map(({ hiddenCount }) => hiddenCount)).toEqual([1, 0, 1]);
    expect(dayOverflow(lanes, 1).map(({ visible }) => visible.length)).toEqual([1, 0, 1]);
  });
});

describe("allDayLanes and dayOverflow", () => {
  it("assigns collision-free lanes and splits each date's bars into visible and hidden", () => {
    const arbitrary = fc.array(
      fc.record({
        start: fc.integer({ min: -5, max: 10 }),
        length: fc.integer({ min: 0, max: 14 }),
      }),
      { maxLength: 32 },
    );

    fc.assert(
      fc.property(arbitrary, fc.integer({ min: 0, max: 9 }), (events, maxVisible) => {
        const occurrences = events.map(({ start, length }, id) =>
          allDay(id, start, start + length),
        );

        const lanes = allDayLanes(occurrences, week, "UTC");

        for (const [column, { visible, hiddenCount }] of dayOverflow(lanes, maxVisible).entries()) {
          const bars = lanes.items.filter(
            (item) => item.column <= column && column < item.column + item.columnSpan,
          );

          const count = events.filter(
            ({ start, length }) => start <= column && start + Math.max(1, length) > column,
          ).length;

          expect(bars).toHaveLength(count);
          expect(new Set(bars.map(({ lane }) => lane)).size).toBe(count);
          expect(visible.length + hiddenCount).toBe(count);
          expect(visible.every(({ lane }) => lane < maxVisible)).toBe(true);
        }
      }),
    );
  });

  it("clips week edges and excludes timed events that only touch one date", () => {
    const occurrences = [
      allDay(0, -1, 8),
      timed(1, jan4Minutes(-30), jan4Minutes(30)),
      timed(2, jan4Minutes(50), jan4Minutes(1440)),
    ];

    expect(allDayLanes(occurrences, week, "UTC").items).toMatchObject([
      {
        column: 0,
        columnSpan: 7,
        lane: 0,
        allDay: true,
        continuesBefore: true,
        continuesAfter: true,
      },
      {
        column: 0,
        columnSpan: 1,
        lane: 1,
        allDay: false,
        continuesBefore: true,
        continuesAfter: false,
      },
    ]);
  });
});

it("opts into single-date timed lanes in instant order, including zero-duration events", () => {
  const occurrences = [
    timed(0, jan4Minutes(80), jan4Minutes(80)),
    timed(1, jan4Minutes(60), jan4Minutes(1440)),
    allDay(2, 0, 1),
  ];

  const lanes = allDayLanes(occurrences, week, "UTC", { includeSingleDayTimed: true });

  expect(
    lanes.items.map(({ occurrence, column, columnSpan, lane }) => [
      occurrence.id,
      column,
      columnSpan,
      lane,
    ]),
  ).toEqual([
    [occurrences[2]?.id, 0, 1, 0],
    [occurrences[1]?.id, 0, 1, 1],
    [occurrences[0]?.id, 0, 1, 2],
  ]);
  expect(dayOverflow(lanes, 2).map(({ hiddenCount }) => hiddenCount)).toEqual([
    1, 0, 0, 0, 0, 0, 0,
  ]);
});
