import { describe, expect, it } from "@effect/vitest";
import fc from "fast-check";
import { glide, rubberBand, unbandPosition } from "../../src/internal/momentum.ts";

describe("glide physics", () => {
  it("decelerates monotonically without a snap", () => {
    fc.assert(
      fc.property(fc.integer({ min: 21, max: 5000 }), fc.boolean(), (magnitude, positive) => {
        const sign = positive ? 1 : -1;
        const motion = glide(30, (magnitude * sign) / 1000, 200);
        let previous = Infinity;

        for (let step = 0; step < 20; step++) {
          const interval = motion.duration / 20;
          const distance = (motion.at((step + 1) * interval) - motion.at(step * interval)) * sign;

          if (distance <= 0 || distance > previous) return false;
          previous = distance;
        }

        return motion.at(motion.duration) === motion.at(motion.duration + 200);
      }),
    );
  });

  it("continues a caught rebound from the same resisted position", () => {
    fc.assert(
      fc.property(fc.integer({ min: -2000, max: 2000 }), (position) => {
        const bounds = { min: 0, max: 100 };
        const resisted = rubberBand(position, bounds, 150);

        return Math.abs(unbandPosition(resisted, bounds, 150) - position) < 1e-8;
      }),
    );
  });

  it("returns inside finite edges after a rebound, including releases already outside", () => {
    const bounds = { min: 0, max: 100 };
    const motion = glide(98, 1, 100, bounds);
    expect(motion.at(50)).toBeGreaterThan(100);
    expect(motion.at(motion.duration)).toBe(100);
    expect(glide(-12, 0, 100, bounds).at(90)).toBeCloseTo(-3);

    const leftward = glide(53, -0.6, 100, bounds);
    expect(leftward.at(leftward.duration)).toBe(0);

    fc.assert(
      fc.property(
        fc.integer({ min: -50, max: 150 }),
        fc.integer({ min: -900, max: 900 }),
        (position, speed) => {
          const from = rubberBand(position, bounds, 100);
          const path = glide(from, speed / 100, 100, bounds);
          const rest = path.at(path.duration);

          return path.at(0) === from && Number.isFinite(path.duration) && rest >= 0 && rest <= 100;
        },
      ),
    );
  });
});
