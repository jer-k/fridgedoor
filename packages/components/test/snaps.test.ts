import { describe, expect, it } from "@effect/vitest";
import fc from "fast-check";
import {
  directionalDestination,
  intersects,
  measureSnaps,
  rebasePosition,
  releaseSnap,
  resistedOffset,
  slideShift,
} from "../src/snaps.ts";

function boxesOf(widths: readonly number[]) {
  let start = 0;

  return widths.map((width) => {
    const box = { start, end: start + width };
    start = box.end;

    return box;
  });
}

const options = {
  align: "start",
  containScroll: true,
  slidesToScroll: "auto",
  loop: false,
} as const;

describe("carousel geometry", () => {
  it("groups whole slides, merges contained ends, and centres uncontained groups", () => {
    const boxes = boxesOf([100, 100, 100, 100, 100]);
    const grouped = measureSnaps(boxes, 200, options);
    expect(grouped.snaps).toEqual([
      { index: 0, offset: 0 },
      { index: 2, offset: 200 },
      { index: 4, offset: 300 },
    ]);
    expect(grouped.bySlide).toEqual([0, 0, 1, 1, 2]);

    const centred = measureSnaps(boxes, 200, {
      ...options,
      align: "center",
      containScroll: false,
      slidesToScroll: 1,
    });

    expect(centred.snaps.map(({ offset }) => offset)).toEqual([-50, 50, 150, 250, 350]);
    expect(measureSnaps(boxes, 300, { ...options, loop: true }).period).toBe(0);
    expect(resistedOffset(-50, 0, 300, 200)).toBeGreaterThan(-50);
  });

  it("returns strictly ordered stops and keeps every selected slide in its assigned view", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 400 }), { maxLength: 30 }),
        fc.integer({ min: 20, max: 800 }),
        fc.constantFrom("start", "center", "end"),
        fc.oneof(fc.integer({ min: 1, max: 6 }), fc.constant("auto" as const)),
        fc.boolean(),
        fc.boolean(),
        (widths, size, align, slidesToScroll, containScroll, loop) => {
          const boxes = boxesOf(widths);

          const { snaps, bySlide, period } = measureSnaps(boxes, size, {
            align,
            slidesToScroll,
            containScroll,
            loop,
          });

          return (
            snaps.every(({ offset }, index) => index === 0 || offset > snaps[index - 1]!.offset) &&
            boxes.every((box, index) => {
              const position = snaps[bySlide[index]!]!.offset;

              return intersects(box, slideShift(box, position, size, period), position, size);
            })
          );
        },
      ),
    );
  });

  it("covers the viewport exactly with one periodic copy of each contiguous slide", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 10, max: 150 }), { minLength: 4, maxLength: 16 }),
        fc.integer({ min: 1, max: 24 }),
        fc.double({ min: -5000, max: 5000, noNaN: true }),
        (widths, size, position) => {
          const boxes = boxesOf(widths);
          const { period } = measureSnaps(boxes, size, { ...options, loop: true });

          if (period === 0) return false;

          const covered = boxes.reduce((total, box) => {
            const shift = slideShift(box, position, size, period);

            return (
              total +
              Math.max(
                0,
                Math.min(box.end + shift, position + size) - Math.max(box.start + shift, position),
              )
            );
          }, 0);

          return Math.abs(size - covered) < 1e-6;
        },
      ),
    );
  });

  it("preserves the anchored slide fraction and loop copy through resizing", () => {
    const before = boxesOf([100, 150, 100]);
    const after = boxesOf([200, 300, 100]);
    expect(rebasePosition(175, before, after, 0, 0)).toBe(350);
    expect(rebasePosition(-175, before, after, 350, 600)).toBe(-250);
  });

  it("projects fast releases, honours one-snap mode, and rejects a slow short drag", () => {
    const snaps = measureSnaps(boxesOf([100, 100, 100, 100, 100]), 100, options).snaps;

    const release = {
      origin: 0,
      snaps,
      period: 0,
      size: 100,
      movement: 15,
      speed: 2,
      fade: false,
      skipSnaps: false,
    };

    expect(releaseSnap(release)).toBe(4);
    expect(releaseSnap({ ...release, skipSnaps: true })).toBe(1);
    expect(releaseSnap({ ...release, fade: true })).toBe(1);
    expect(releaseSnap({ ...release, speed: 0 })).toBe(0);
    expect(releaseSnap({ ...release, movement: -30, speed: 0, period: 500 })).toBe(4);
  });

  it("projects from the snap nearest the visual gesture origin, including across the seam", () => {
    const snaps = measureSnaps(boxesOf([100, 100, 100, 100, 100, 100]), 100, options).snaps;

    const release = {
      origin: 12,
      snaps,
      period: 0,
      size: 100,
      movement: 30,
      speed: 0,
      fade: false,
      skipSnaps: false,
    };

    expect(releaseSnap(release)).toBe(1);
    expect(releaseSnap({ ...release, origin: 612, period: 600 })).toBe(1);
    expect(releaseSnap({ ...release, origin: -90, period: 600 })).toBe(0);
  });

  it("advances from the unwrapped destination through a seam in either direction", () => {
    expect(directionalDestination(200, 200, 0, 1, 300)).toBe(300);
    expect(directionalDestination(300, 0, 100, 1, 300)).toBe(400);
    expect(directionalDestination(-200, 100, 0, -1, 300)).toBe(-300);
    expect(directionalDestination(-300, 0, 200, -1, 300)).toBe(-400);
  });
});
