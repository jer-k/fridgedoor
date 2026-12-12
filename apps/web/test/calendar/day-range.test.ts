import { expect, it } from "@effect/vitest";
import { Schema } from "effect";
import {
  CalendarDate,
  calendarDateRange,
  calendarDayRange,
  calendarPeriod,
  lastCalendarDate,
} from "../../src/calendar/day-range.ts";

it("uses consecutive local midnights for short and long DST days", () => {
  const timeZone = "America/Los_Angeles";
  const spring = calendarDayRange(Temporal.PlainDate.from("2026-03-08"), timeZone);
  const fall = calendarDayRange(Temporal.PlainDate.from("2026-11-01"), timeZone);

  expect(spring).toEqual({
    query: { from: "2026-03-08T08:00:00Z", to: "2026-03-09T07:00:00Z", timeZone },
    dates: { from: "2026-03-08", to: "2026-03-09" },
  });
  expect(fall).toEqual({
    query: { from: "2026-11-01T07:00:00Z", to: "2026-11-02T08:00:00Z", timeZone },
    dates: { from: "2026-11-01", to: "2026-11-02" },
  });
});

it("leaves room for adjacent dates in the first and last display months", () => {
  const accepts = Schema.is(CalendarDate);

  expect(accepts("0000-12-31")).toBe(false);
  expect(accepts("0001-01-01")).toBe(true);
  expect(accepts("9998-12-31")).toBe(true);
  expect(accepts("9999-01-01")).toBe(false);
});

it("queries from local midnight across a week with a clock change", () => {
  const zone = "America/Los_Angeles";
  const spring = calendarDateRange(Temporal.PlainDate.from("2026-03-02"), 7, zone);
  const fall = calendarDateRange(Temporal.PlainDate.from("2026-10-26"), 7, zone);

  expect(spring.query).toEqual({
    from: "2026-03-02T08:00:00Z",
    to: "2026-03-09T07:00:00Z",
    timeZone: zone,
  });
  expect(fall.query).toEqual({
    from: "2026-10-26T07:00:00Z",
    to: "2026-11-02T08:00:00Z",
    timeZone: zone,
  });
});

it("keeps adjacent compact periods contiguous and clips the final period to the supported bounds", () => {
  const compact = calendarPeriod("2027-01-01", 3);
  expect(compact.dateAt(compact.index)).toBe("2026-12-31");
  expect(compact.dateAt(compact.index + 1)).toBe("2027-01-03");
  expect(compact.dateIn(compact.index - 1)).toBe("2026-12-29");

  const final = calendarPeriod(lastCalendarDate, 7);
  expect(final.index).toBe(final.max);
  expect(final.dateIn(final.max)).toBe(lastCalendarDate);
  expect(
    Temporal.PlainDate.from(final.dateAt(final.max))
      .add({ days: final.daysAt(final.max) - 1 })
      .toString(),
  ).toBe(lastCalendarDate);
});
