import fc from "fast-check";
import { expect, it } from "vitest";
import {
  monthAtPage,
  pageOfMonth,
  pageOfWeek,
  shiftMonth,
  shiftWeek,
  weekAtPage,
} from "../src/paging.ts";

const isoDate = fc
  .date({
    min: new Date("0100-01-01"),
    max: new Date("9800-12-31"),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString().slice(0, 10));

const index = fc.integer({ min: -1100, max: 1100 });

it("round-trips signed month and week pages for arbitrary Gregorian anchors", () => {
  fc.assert(
    fc.property(isoDate, index, fc.integer({ min: 0, max: 6 }), (anchor, page, weekday) => {
      const start = weekAtPage(anchor, page);
      const inside = new Date(Date.parse(start) + weekday * 86_400_000).toISOString().slice(0, 10);

      expect(pageOfMonth(anchor, monthAtPage(anchor, page))).toBe(page);
      expect(pageOfWeek(anchor, start)).toBe(page);
      expect(pageOfWeek(anchor, inside)).toBe(page);
    }),
  );
});

it("clamps leap-year month shifts and assigns dates before the anchor to earlier pages", () => {
  expect(shiftMonth("2024-01-31", 1)).toBe("2024-02-29");
  expect(shiftMonth("2026-03-31", -1)).toBe("2026-02-28");
  expect(monthAtPage("2026-12", 1)).toBe("2027-01");
  expect(shiftWeek("2026-01-01", -1)).toBe("2025-12-25");
  expect(pageOfWeek("2026-01-01", "2025-12-31")).toBe(-1);
});

it("keeps both boundary months and dates in four-digit form", () => {
  expect(monthAtPage("0001-02", -1)).toBe("0001-01");
  expect(monthAtPage("9999-11", 1)).toBe("9999-12");
  expect(shiftMonth("0001-02-01", -1)).toBe("0001-01-01");
  expect(shiftMonth("9999-10-31", 2)).toBe("9999-12-31");
  expect(shiftWeek("0001-01-08", -1)).toBe("0001-01-01");
  expect(shiftWeek("9999-12-24", 1)).toBe("9999-12-31");
  expect(weekAtPage("0001-01-08", -1)).toBe("0001-01-01");
  expect(weekAtPage("9999-12-24", 1)).toBe("9999-12-31");
});

it("rejects paging results before year 0001 or after year 9999", () => {
  expect(() => monthAtPage("0001-01", -1)).toThrow(RangeError);
  expect(() => monthAtPage("9999-12", 1)).toThrow(RangeError);
  expect(() => shiftMonth("0001-01-31", -1)).toThrow(RangeError);
  expect(() => shiftMonth("9999-12-31", 1)).toThrow(RangeError);
  expect(() => shiftWeek("0001-01-01", -1)).toThrow(RangeError);
  expect(() => shiftWeek("9999-12-31", 1)).toThrow(RangeError);
  expect(() => weekAtPage("0001-01-07", -1)).toThrow(RangeError);
  expect(() => weekAtPage("9999-12-25", 1)).toThrow(RangeError);
});
