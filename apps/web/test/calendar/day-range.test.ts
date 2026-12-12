import { expect, it } from "@effect/vitest";
import { Schema } from "effect";
import { CalendarDate, calendarDayRange } from "../../src/calendar/day-range.ts";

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
