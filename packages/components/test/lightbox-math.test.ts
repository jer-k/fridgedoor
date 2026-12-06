import { describe, expect, it } from "@effect/vitest";
import fc from "fast-check";
import {
  boundPan,
  fitSize,
  panLimits,
  shouldDismiss,
  zoomLimit,
  zoomPan,
} from "../src/lightbox-math.ts";

const dimension = fc.integer({ min: 1, max: 4000 });

const size = fc.record({ width: dimension, height: dimension });

const coordinate = fc.integer({ min: -4000, max: 4000 });

const point = fc.record({ x: coordinate, y: coordinate });

describe("lightbox geometry", () => {
  it("fits portrait and landscape images, with a resolution-derived zoom limit", () => {
    expect(fitSize({ width: 400, height: 800 }, { width: 300, height: 300 })).toEqual({
      width: 150,
      height: 300,
    });
    expect(zoomLimit({ width: 900, height: 500 }, { width: 100, height: 60 })).toBe(4);
    expect(zoomLimit({ width: 900, height: 500 }, { width: 800, height: 400 })).toBe(2);
    expect(zoomLimit({ width: 900, height: 500 }, { width: 800, height: 400 }, 3)).toBe(3);

    fc.assert(
      fc.property(size, size, (natural, viewport) => {
        const fitted = fitSize(natural, viewport);

        return (
          fitted.width <= viewport.width + 1e-8 &&
          fitted.height <= viewport.height + 1e-8 &&
          (Math.abs(fitted.width - viewport.width) < 1e-8 ||
            Math.abs(fitted.height - viewport.height) < 1e-8) &&
          Math.abs(fitted.width / fitted.height - natural.width / natural.height) < 1e-8
        );
      }),
    );
  });

  it("holds the same image point through zoom and focal translation", () => {
    expect(zoomPan({ x: 0, y: 0 }, 2, { x: 10, y: 20 }, { x: 15, y: 30 })).toEqual({
      x: -5,
      y: -10,
    });

    fc.assert(
      fc.property(point, point, point, fc.integer({ min: 1, max: 60 }), (pan, from, to, scaled) => {
        const ratio = scaled / 10;
        const moved = zoomPan(pan, ratio, from, to);

        return (
          Math.abs((to.x - moved.x) / ratio - (from.x - pan.x)) < 1e-8 &&
          Math.abs((to.y - moved.y) / ratio - (from.y - pan.y)) < 1e-8
        );
      }),
    );
  });

  it("clamps pan, centers undersized dimensions, and rubber-bands less than the attempted drag", () => {
    const area = { width: 600, height: 400 };
    expect(boundPan({ x: -400, y: 300 }, { width: 200, height: 400 }, area, 2)).toEqual({
      x: 0,
      y: 200,
    });

    fc.assert(
      fc.property(
        size,
        size,
        point,
        fc.integer({ min: 1, max: 4 }),
        (natural, area, attempted, zoom) => {
          const fitted = fitSize(natural, area);
          const limits = panLimits(fitted, area, zoom);
          const clamped = boundPan(attempted, fitted, area, zoom);
          const elastic = boundPan(attempted, fitted, area, zoom, true);

          return (["x", "y"] as const).every(
            (axis) =>
              Math.abs(clamped[axis]) <= limits[axis].max &&
              Math.abs(elastic[axis]) >= Math.abs(clamped[axis]) &&
              Math.abs(elastic[axis]) <= Math.abs(attempted[axis]) + 1e-8 &&
              (limits[axis].max > 0 || elastic[axis] === 0),
          );
        },
      ),
    );
  });

  it("recognizes a downward distance or flick and never dismisses an upward drag", () => {
    expect(shouldDismiss(25, 0.8, 500)).toBe(true);
    expect(shouldDismiss(25, 0.1, 500)).toBe(false);
    expect(shouldDismiss(120, 0, 500)).toBe(true);
    expect(shouldDismiss(12, 10, 500)).toBe(false);

    fc.assert(
      fc.property(
        dimension,
        dimension,
        dimension,
        (height, travel, extra) =>
          !shouldDismiss(-travel, extra, height) &&
          (!shouldDismiss(travel, 0, height) || shouldDismiss(travel + extra, 0, height)),
      ),
    );
  });
});
