import { rubberBand } from "./internal/momentum.ts";

/** A slide's untransformed interval on the logical axis, in CSS pixels. */
export interface SlideBox {
  readonly start: number;
  readonly end: number;
}

/** A distinct stop; index is the first slide assigned to it. */
export interface Snap {
  readonly index: number;
  readonly offset: number;
}

interface Options {
  readonly align: "start" | "center" | "end";
  readonly containScroll: boolean;
  readonly slidesToScroll: number | "auto";
  readonly loop: boolean;
}

const epsilon = 0.125;

const alignment = { start: 0, center: 0.5, end: 1 };

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Measure groups in slide order, coalescing stops clamped to the same position. */
export function measureSnaps(boxes: readonly SlideBox[], size: number, options: Options) {
  const length = boxes.at(-1)?.end ?? 0;

  const looping =
    options.loop &&
    boxes.length > 1 &&
    size > 0 &&
    length + epsilon >= size * 2 &&
    boxes.every(({ start, end }) => end - start <= length - size + epsilon);

  const snaps: Snap[] = [];
  const bySlide: number[] = [];
  let first = 0;

  while (first < boxes.length) {
    const start = boxes[first]!.start;
    const maxGroup = options.slidesToScroll === "auto" ? Infinity : options.slidesToScroll;
    let next = first + 1;

    while (
      next < boxes.length &&
      next - first < maxGroup &&
      boxes[next]!.end <= start + size + epsilon
    ) {
      next++;
    }

    const space = size - (boxes[next - 1]!.end - start);

    const aligned = start - space * alignment[options.align];

    const offset =
      options.containScroll && !looping ? clamp(aligned, 0, Math.max(0, length - size)) : aligned;

    const previous = snaps.at(-1);

    if (previous === undefined || offset > previous.offset + epsilon) {
      snaps.push({ index: first, offset });
    }

    while (first < next) {
      bySlide.push(snaps.length - 1);
      first++;
    }
  }

  return { snaps, bySlide, period: looping ? length : 0 };
}

/** Return the requested neighbouring snap slot, wrapping only when possible. */
export function stepSnap(slot: number, step: number, count: number, loop: boolean) {
  if (count < 2) return slot;
  const next = slot + step;

  return loop ? ((next % count) + count) % count : clamp(next, 0, count - 1);
}

/** Find the periodic copy nearest a viewport position. */
export function nearestCopy(offset: number, reference: number, period: number): number {
  return period > 0 ? offset + Math.round((reference - offset) / period) * period : offset;
}

/** Advance from an unwrapped snap to its destination in the requested direction. */
export function directionalDestination(
  from: number,
  previousOffset: number,
  nextOffset: number,
  step: number,
  period: number,
) {
  const delta = nextOffset - previousOffset;

  return from + delta + (delta * step < 0 ? step * period : 0);
}

/** Move a slide by whole periods, with its seam outside the viewport. */
export function slideShift(box: SlideBox, position: number, size: number, period: number) {
  const center = (box.start + box.end) / 2;

  return nearestCopy(center, position + size / 2, period) - center;
}

/** Test intersection, ignoring floating-point residue at a shared edge. */
export function intersects(box: SlideBox, shift: number, position: number, size: number) {
  return box.end + shift > position + epsilon && box.start + shift < position + size - epsilon;
}

/** Attach unbounded drag movement to finite stops with a bounded rubber band. */
export function resistedOffset(position: number, min: number, max: number, size: number) {
  return rubberBand(position, { min, max }, size);
}

/** Find the slide whose alignment point is nearest the viewport alignment point. */
export function nearestSlide(
  boxes: readonly SlideBox[],
  position: number,
  size: number,
  align: Options["align"],
  period: number,
) {
  const fraction = alignment[align];
  const point = position + size * fraction;
  let nearest = 0;
  let distance = Infinity;

  boxes.forEach(({ start, end }, index) => {
    const anchor = start + (end - start) * fraction;
    const candidate = Math.abs(nearestCopy(anchor, point, period) - point);

    if (candidate < distance) {
      nearest = index;
      distance = candidate;
    }
  });

  return nearest;
}

interface Release {
  readonly origin: number;
  readonly snaps: readonly Snap[];
  readonly period: number;
  readonly size: number;
  readonly movement: number;
  readonly speed: number;
  readonly skipSnaps: boolean;
  readonly fade: boolean;
}

/** Project a release in its logical direction, choosing the closest eligible stop. */
export function releaseSnap(release: Release) {
  const { origin, snaps, period, size, movement, speed, skipSnaps, fade } = release;
  let slot = 0;
  let closest = Infinity;

  snaps.forEach(({ offset }, index) => {
    const distance = Math.abs(nearestCopy(offset, origin, period) - origin);

    if (distance < closest) {
      slot = index;
      closest = distance;
    }
  });

  const flick = Math.abs(speed) >= 0.5;
  const step = Math.sign(flick ? speed : movement);
  const adjacent = stepSnap(slot, step, snaps.length, period > 0);

  if (adjacent === slot) return slot;
  const start = snaps[slot]!.offset;

  const distance = (candidate: number) => {
    const offset = snaps[candidate]!.offset - start;

    return period > 0 && offset * step <= 0 ? offset + step * period : offset;
  };

  if (!flick && Math.abs(movement) < Math.min(size, Math.abs(distance(adjacent))) * 0.25)
    return slot;

  if (skipSnaps || fade) return adjacent;
  const projected = movement + (flick ? speed * 180 : 0);
  let best = adjacent;

  for (let hops = 2; hops < snaps.length; hops++) {
    const candidate = stepSnap(slot, hops * step, snaps.length, period > 0);

    if (Math.abs(distance(candidate) - projected) >= Math.abs(distance(best) - projected)) break;
    best = candidate;
  }

  return best;
}

/** Keep a moving viewport anchored to the same portion of a resized slide. */
export function rebasePosition(
  position: number,
  before: readonly SlideBox[],
  after: readonly SlideBox[],
  oldPeriod: number,
  newPeriod: number,
) {
  if (before.length !== after.length || before.length === 0) return position;
  const cycle = oldPeriod > 0 ? Math.floor(position / oldPeriod) : 0;
  const offset = position - cycle * oldPeriod;

  const index = Math.max(
    0,
    before.findLastIndex(({ start }) => start <= offset),
  );

  const a = before[index]!;
  const b = after[index]!;
  const span = (before[index + 1]?.start ?? a.end) - a.start;
  const resized = (after[index + 1]?.start ?? b.end) - b.start;
  const progress = span > 0 ? (offset - a.start) / span : 0;

  return cycle * newPeriod + b.start + progress * resized;
}
