import { clampPosition, rubberBand } from "./internal/momentum.ts";

/** Natural, fitted or viewport dimensions in pixels. */
export interface Size {
  readonly width: number;
  readonly height: number;
}

/** A point relative to the center of the viewport. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Fit an image into the viewport while preserving its aspect ratio. */
export function fitSize(natural: Size, viewport: Size): Size {
  const ratio = Math.min(viewport.width / natural.width, viewport.height / natural.height);

  return { width: natural.width * ratio, height: natural.height * ratio };
}

/** Derive a useful zoom range from the fitted size and natural resolution. */
export function zoomLimit(natural: Size, fitted: Size, maximum?: number) {
  return maximum ?? Math.min(4, Math.max(2, natural.width / fitted.width));
}

/** Keep the image point at the old focal point aligned with the new focal point. */
export function zoomPan(pan: Point, ratio: number, before: Point, after: Point): Point {
  return {
    x: after.x - (before.x - pan.x) * ratio,
    y: after.y - (before.y - pan.y) * ratio,
  };
}

/** Find the symmetric pan limits on each axis at the given zoom. */
export function panLimits(fitted: Size, viewport: Size, scale: number) {
  const dx = Math.max(0, (fitted.width * scale - viewport.width) / 2);
  const dy = Math.max(0, (fitted.height * scale - viewport.height) / 2);

  return { x: { min: dx === 0 ? 0 : -dx, max: dx }, y: { min: dy === 0 ? 0 : -dy, max: dy } };
}

/** Limit the pan to its image edges, optionally with damped drag overshoot. */
export function boundPan(
  pan: Point,
  fitted: Size,
  viewport: Size,
  scale: number,
  elastic = false,
): Point {
  const { x, y } = panLimits(fitted, viewport, scale);

  return {
    x: elastic && x.max > 0 ? rubberBand(pan.x, x, viewport.width * 0.35) : clampPosition(pan.x, x),
    y:
      elastic && y.max > 0 ? rubberBand(pan.y, y, viewport.height * 0.35) : clampPosition(pan.y, y),
  };
}

/** Decide whether a downward drag has enough distance or speed to close. */
export function shouldDismiss(distance: number, speed: number, height: number) {
  return (
    height > 0 && distance > 0 && (distance >= height * 0.22 || (distance >= 18 && speed >= 0.65))
  );
}
