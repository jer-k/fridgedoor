/** Inclusive limits on one axis. */
export interface Bounds {
  readonly min: number;
  readonly max: number;
}

/** Limit a logical position to one axis. */
export function clampPosition(position: number, { min, max }: Bounds) {
  return Math.max(min, Math.min(max, position));
}

/** Dampen overshoot while preserving movement inside the limits. */
export function rubberBand(position: number, bounds: Bounds, size: number) {
  const edge = clampPosition(position, bounds);
  const excess = position - edge;
  const extent = Math.max(1, size * 0.3);

  return edge + excess / (1 + Math.abs(excess) / extent);
}

/** Recover the attempted drag position when a pointer catches a resisted edge. */
export function unbandPosition(position: number, bounds: Bounds, size: number) {
  const edge = clampPosition(position, bounds);
  const excess = position - edge;
  const extent = Math.max(1, size * 0.3);

  return edge + excess / Math.max(0.001, 1 - Math.abs(excess) / extent);
}

const friction = 0.007;

const restSpeed = 0.02;

const bounceTime = 180;

/** Plan a glide in pixels and milliseconds, with an optional single rebound at an edge. */
export function glide(from: number, speed: number, size: number, bounds?: Bounds) {
  const velocity = Math.max(-5, Math.min(5, speed));
  const duration = Math.max(0, Math.log(Math.abs(velocity) / restSpeed) / friction);
  const distance = (time: number) => (-velocity * Math.expm1(-time * friction)) / friction;
  const landing = from + distance(duration);

  if (
    bounds === undefined ||
    (clampPosition(from, bounds) === from && clampPosition(landing, bounds) === landing)
  ) {
    return {
      duration,
      at: (time: number) => from + distance(Math.min(duration, Math.max(0, time))),
    };
  }

  const startEdge = clampPosition(from, bounds);
  const outside = from !== startEdge;
  const edge = outside ? startEdge : clampPosition(landing, bounds);
  const impact = outside ? 0 : -Math.log1p(((from - edge) * friction) / velocity) / friction;
  const impactVelocity = velocity * Math.exp(-impact * friction);
  const outward = Math.sign(outside ? from - edge : landing - edge);
  const extra = outward * Math.min(size * 0.12, Math.max(0, outward * impactVelocity) * 45);
  const excess = from - startEdge;
  const reboundDuration = impact + bounceTime;

  return {
    duration: reboundDuration,
    at: (time: number) => {
      if (time >= reboundDuration) return edge;

      if (time <= impact) return from + distance(Math.max(0, time));

      const progress = (time - impact) / bounceTime;

      return edge + (excess + extra * 4 * progress) * (1 - progress) ** 2;
    },
  };
}
