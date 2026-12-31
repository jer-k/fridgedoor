import { expect, it } from "@effect/vitest";
import { boardRange, nextBoardRefresh } from "#domain/tasks/board-time";
import { exampleOccurrence } from "../../tasks/components/board-fixtures.ts";

it("uses local midnight on both sides of a daylight-saving change", () => {
  const range = boardRange(Date.parse("2026-03-08T20:00:00Z"), "America/Los_Angeles", "today");

  expect(range).toEqual({
    from: "2026-03-08T08:00:00.000Z",
    to: "2026-03-09T07:00:00.000Z",
    days: ["2026-03-08"],
    timeZone: "America/Los_Angeles",
  });
});

it("starts weeks on Monday in the board's zone", () => {
  const range = boardRange(Date.parse("2026-12-07T03:00:00Z"), "America/Los_Angeles", "week");

  expect(range.days).toHaveLength(7);
  expect(range.days[0]).toBe("2026-11-30");
  expect(range.days.at(-1)).toBe("2026-12-06");
  expect(range.to).toBe("2026-12-07T08:00:00.000Z");
});

it("wakes before midnight for the next deadline", () => {
  const now = Date.parse("2026-12-01T18:00:00Z");
  const morning = exampleOccurrence("Brush teeth", { partOfDay: "morning" });

  expect(nextBoardRefresh(now, "America/Los_Angeles", [morning])).toBe(
    Date.parse("2026-12-01T20:00:00Z"),
  );
});
