import { expect, it } from "@effect/vitest";
import { calendarDayRange } from "../../src/calendar/day-range.ts";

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
