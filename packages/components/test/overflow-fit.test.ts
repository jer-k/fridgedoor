import { describe, expect, it } from "@effect/vitest";
import { fitOverflowItems } from "../src/overflow-fit.ts";

describe("OverflowGroup fitting", () => {
  it("uses the full width when every item fits without the counter", () => {
    expect(fitOverflowItems([38.5, 52.25], 93.25, 2.5, 60)).toBe(2);
    expect(fitOverflowItems([38.5, 52.25], 93, 2.5, 60)).toBe(0);
    expect(fitOverflowItems([38.5], 38.5, 9, 60)).toBe(1);
  });

  it("allows an exact fit with the counter and a gap after each visible item", () => {
    expect(fitOverflowItems([28.5, 34.5, 70], 87, 3, 18)).toBe(2);
    expect(fitOverflowItems([28.5, 34.5, 70], 86.75, 3, 18)).toBe(1);
  });

  it("keeps order when smaller items could fit past an oversized item", () => {
    expect(fitOverflowItems([66, 12, 12], 54, 4, 18)).toBe(0);
    expect(fitOverflowItems([22, 66, 12], 64, 4, 18)).toBe(1);
  });

  it("handles an empty group or a viewport narrower than the counter", () => {
    expect(fitOverflowItems([], 0, 8, 24)).toBe(0);
    expect(fitOverflowItems([12, 18], 12, 0, 24)).toBe(0);
    expect(fitOverflowItems([12, 18], 0, 0, 24)).toBe(0);
    expect(fitOverflowItems([0, 0], 0, 0, 24)).toBe(2);
  });
});
