import { describe, expect, it } from "@effect/vitest";
import fc from "fast-check";
import {
  axisSign,
  dragOffset,
  rebaseOffset,
  recordSample,
  releasedPage,
  settleDuration,
  velocity,
} from "../../src/internal/gesture.ts";

describe("pager gesture maths", () => {
  it("uses distance or a recent flick to request one page in reading order", () => {
    expect(releasedPage({ index: -3 }, -0.3, 0, 0.25, 1)).toBe(-2);
    expect(releasedPage({ index: -3 }, -0.2, 0, 0.25, 1)).toBeNull();
    expect(releasedPage({ index: -3 }, -0.4, 0.7, 0.25, 1)).toBe(-2);
    expect(releasedPage({ index: -3 }, 0.04, -0.7, 0.25, 1)).toBe(-2);
    expect(releasedPage({ index: -3 }, 0.3, 0, 0.25, axisSign("horizontal", "rtl"))).toBe(-2);
    expect(releasedPage({ index: -3 }, -0.3, 0, 0.25, axisSign("vertical", "rtl"))).toBe(-2);
  });

  it("never requests more than one step or beyond the bounds", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -50, max: 50 }),
        fc.integer({ min: 0, max: 25 }),
        fc.integer({ min: 0, max: 25 }),
        fc.double({ min: -5, max: 5, noNaN: true }),
        fc.double({ min: -5, max: 5, noNaN: true }),
        fc.constantFrom(-1, 1),
        (index, before, after, displacement, speed, sign) => {
          const min = index - before;
          const max = index + after;
          const result = releasedPage({ index, min, max }, displacement, speed, 0.25, sign);

          return (
            result === null || (Math.abs(result - index) === 1 && result >= min && result <= max)
          );
        },
      ),
    );
  });

  it("increases edge resistance monotonically with a bounded offset", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 100, noNaN: true }),
        fc.double({ min: 0, max: 100, noNaN: true }),
        (first, added) => {
          const limits = { index: 0, min: 0 };
          const a = dragOffset(limits, first, 1);
          const b = dragOffset(limits, first + added, 1);

          return (
            a.offset >= 0 &&
            a.offset <= b.offset &&
            b.offset <= 0.3 &&
            a.resistance <= b.resistance &&
            b.resistance <= 1
          );
        },
      ),
    );
    expect(dragOffset({ index: 0, min: 0 }, -5, 1)).toEqual({ offset: -1, resistance: 0 });
  });

  it("drops stale velocity and shortens a settle with a faster release", () => {
    const start = { position: 0, time: 0 };
    const moved = { position: 24, time: 32 };
    const fresh = recordSample(start, start, moved);
    expect(velocity(fresh, moved, 36)).toBe(0.75);
    expect(velocity(fresh, moved, 150)).toBe(0);
    const afterPause = { position: 25, time: 130 };
    expect(recordSample(fresh, moved, afterPause)).toBe(afterPause);
    expect(settleDuration(0.75)).toBeLessThan(settleDuration(0));
    expect(settleDuration(-100)).toBe(settleDuration(100));
  });

  it("rebases adjacent changes within the rendered window in either reading direction", () => {
    expect(rebaseOffset(0.4, 1, 1, 1, 1)).toBe(1);
    expect(rebaseOffset(-0.4, 1, -1, 1, 1)).toBe(-1);
    expect(rebaseOffset(-0.4, -1, 1, 0, 1)).toBe(-1);
    expect(rebaseOffset(-0.4, 1, 1, 1, 0)).toBeCloseTo(0.6);
    expect(rebaseOffset(0, 1, 1, 0, 0)).toBe(0);
  });
});
