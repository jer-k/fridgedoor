interface Limits {
  readonly index: number;
  readonly min?: number | undefined;
  readonly max?: number | undefined;
}

const flickSpeed = 0.5;

const sampleWindow = 80;

/** A position in pixels sampled at a monotonic time in milliseconds. */
export interface Sample {
  readonly position: number;
  readonly time: number;
}

/** Retain a recent velocity baseline, dropping it after a pause. */
export function recordSample(baseline: Sample, previous: Sample, next: Sample): Sample {
  if (next.time - previous.time > sampleWindow) return next;

  return next.time - baseline.time > sampleWindow ? previous : baseline;
}

/** Recent signed speed in pixels per millisecond, with stale samples ignored. */
export function velocity(baseline: Sample, last: Sample, time: number): number {
  if (time - last.time > sampleWindow) return 0;

  return (last.position - baseline.position) / Math.max(16, last.time - baseline.time);
}

/** Convert a physical page placement to an index step and vice versa. */
export function axisSign(orientation: "horizontal" | "vertical", direction: "ltr" | "rtl") {
  return orientation === "horizontal" && direction === "rtl" ? -1 : 1;
}

/** Return a neighboring index if it can be requested. */
export function neighbor(limits: Limits, step: number): number | null {
  const index = limits.index + step;

  return Number.isSafeInteger(index) &&
    index !== limits.index &&
    index >= (limits.min ?? -Infinity) &&
    index <= (limits.max ?? Infinity)
    ? index
    : null;
}

/** Decide a one-page release from normalized displacement and physical speed. */
export function releasedPage(
  limits: Limits,
  displacement: number,
  speed: number,
  threshold: number,
  sign: number,
): number | null {
  if (displacement !== 0 && Math.abs(displacement) >= threshold) {
    return neighbor(limits, -Math.sign(displacement) * sign);
  }

  return Math.abs(speed) >= flickSpeed ? neighbor(limits, -Math.sign(speed) * sign) : null;
}

/** Map attempted movement to a bounded offset and edge-resistance progress. */
export function dragOffset(limits: Limits, movement: number, sign: number) {
  if (movement === 0) return { offset: 0, resistance: 0 };
  const amount = Math.abs(movement);

  if (neighbor(limits, -Math.sign(movement) * sign) !== null) {
    return { offset: Math.sign(movement) * Math.min(1, amount), resistance: 0 };
  }

  const resistance = amount / (1 + amount);

  return { offset: Math.sign(movement) * 0.3 * resistance, resistance };
}

/** Rebase a page change and keep its starting translation within the rendered pages. */
export function rebaseOffset(
  offset: number,
  step: number,
  sign: number,
  pagesBefore: number,
  pagesAfter: number,
): number {
  const logical = offset * sign + step;

  return sign * Math.max(-pagesAfter, Math.min(pagesBefore, logical));
}

/** Shorten the transform transition as release speed increases. */
export function settleDuration(speed: number): number {
  return Math.round(Math.max(120, 260 / (1 + Math.abs(speed))));
}
