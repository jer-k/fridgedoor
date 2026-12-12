import { recordSample, velocity } from "./gesture.ts";
import type { Sample } from "./gesture.ts";

interface Movement {
  baseline: Sample;
  last: Sample;
}

interface PointerGesture extends Movement {
  readonly kind: "swipe";
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly mouse: boolean;
  active: boolean;
}

interface WheelGesture extends Movement {
  readonly kind: "wheel";
}

/** Current pointer candidate or active wheel gesture. */
export type Gesture = PointerGesture | WheelGesture;

const slop = 8;

const wheelIdle = 140;

const ignoresSwipe = "input, select, textarea, [contenteditable], [data-swipe-ignore]";

const touchOnly = "button, a, label";

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

const pagingViewports = "[data-pager-viewport], [data-carousel-viewport]";

const horizontalViewports = `${pagingViewports}, [data-swipe-actions-viewport]`;

interface SwipeOptions {
  readonly horizontal: () => boolean;
  readonly size: () => number;
  readonly mouse: () => boolean;
  readonly wheel: () => boolean;
  readonly blocked: () => boolean;
  readonly ignoresTarget?: (target: Element) => boolean;
  readonly cancelOnBlur?: boolean;
  readonly candidate?: () => void;
  readonly abandoned?: () => void;
  readonly start: () => void;
  readonly move: (gesture: Gesture) => void;
  readonly cancel: () => void;
  readonly release: (gesture: Gesture, speed: number) => void;
}

/** Whether a pointer or wheel gesture has taken over motion. */
export function isSwiping(gesture: Gesture | null): gesture is Gesture {
  return gesture?.kind === "wheel" || gesture?.active === true;
}

/** Track input for one viewport until disposed, delegating motion policy to the mount. */
export function trackSwipe(node: HTMLElement, view: Window, options: SwipeOptions) {
  const document = node.ownerDocument;
  const listening = new AbortController();
  const { signal } = listening;
  const reducedMotionChanges = view.matchMedia(reducedMotionQuery);
  let gesture: Gesture | null = null;
  let wheelTimer: number | undefined;
  let suppressClick = false;

  const sample = (g: Gesture, position: number, time: number) => {
    const next = { position, time };
    g.baseline = recordSample(g.baseline, g.last, next);
    g.last = next;
    options.move(g);
  };

  const clearGesture = () => {
    const g = gesture;
    gesture = null;
    view.clearTimeout(wheelTimer);
    wheelTimer = undefined;

    if (g?.kind === "swipe" && node.hasPointerCapture(g.id)) node.releasePointerCapture(g.id);

    return g;
  };

  const cancel = () => {
    const g = clearGesture();

    if (g === null) return;

    if (g.kind === "swipe" && !g.active) {
      options.abandoned?.();

      return;
    }

    options.cancel();
  };

  const clearPendingPointer = () => {
    if (gesture?.kind === "swipe" && !gesture.active) {
      clearGesture();
      options.abandoned?.();
    }
  };

  const release = (time: number) => {
    const g = clearGesture();

    if (g === null) return;

    if (g.kind === "swipe" && !g.active) {
      options.abandoned?.();

      return;
    }

    const speed = velocity(g.baseline, g.last, time);
    options.release(g, speed);
  };

  const ownTarget = (event: Event) =>
    event.target instanceof Element &&
    event.target.closest(options.horizontal() ? horizontalViewports : pagingViewports) === node
      ? event.target
      : null;

  const selected = () => {
    const selection = document.getSelection();

    return (
      selection !== null &&
      !selection.isCollapsed &&
      (node.contains(selection.anchorNode) || node.contains(selection.focusNode))
    );
  };

  const pointerDown = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick = false;

    const target = ownTarget(event);

    if (target === null) return;
    clearPendingPointer();

    const mouse = event.pointerType === "mouse";

    if (
      gesture !== null ||
      options.blocked() ||
      event.defaultPrevented ||
      (mouse && !options.mouse()) ||
      target.closest(ignoresSwipe) !== null ||
      options.ignoresTarget?.(target) === true ||
      (event.pointerType !== "touch" && target.closest(touchOnly) !== null) ||
      selected()
    )
      return;

    const start = { position: 0, time: event.timeStamp };
    gesture = {
      kind: "swipe",
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      mouse,
      active: false,
      baseline: start,
      last: start,
    };
    options.candidate?.();
  };

  const pointerMove = (event: PointerEvent) => {
    const g = gesture;

    if (g?.kind !== "swipe" || g.id !== event.pointerId) return;
    const dx = event.clientX - g.x;
    const dy = event.clientY - g.y;
    const along = options.horizontal() ? dx : dy;
    const across = options.horizontal() ? dy : dx;

    if (!g.active) {
      if (g.mouse && (event.buttons & 1) === 0) {
        clearPendingPointer();

        return;
      }

      if (Math.max(Math.abs(along), Math.abs(across)) < slop) return;

      if (Math.abs(along) <= Math.abs(across) || selected()) {
        clearPendingPointer();

        return;
      }

      node.setPointerCapture(g.id);
      g.active = true;
      suppressClick = true;
      options.start();
    }

    if (event.cancelable) event.preventDefault();
    sample(g, along, event.timeStamp);
  };

  const pointerUp = (event: PointerEvent) => {
    if (gesture?.kind === "swipe" && gesture.id === event.pointerId) release(event.timeStamp);
  };

  const pointerCancel = (event: PointerEvent) => {
    if (gesture?.kind === "swipe" && gesture.id === event.pointerId) cancel();
  };

  const competingTouch = (event: PointerEvent) => {
    if (event.pointerType === "touch" && !event.isPrimary) cancel();
  };

  const lostCapture = (event: PointerEvent) => {
    if (event.target === node) pointerCancel(event);
  };

  const click = (event: MouseEvent) => {
    if (event.detail === 0 || !suppressClick) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  const wheel = (event: WheelEvent) => {
    if (
      !options.wheel() ||
      event.ctrlKey ||
      event.defaultPrevented ||
      ownTarget(event) === null ||
      gesture?.kind === "swipe" ||
      options.blocked()
    )
      return;
    const mode = event.deltaMode;
    const along = options.horizontal() ? event.deltaX : event.deltaY;
    const across = options.horizontal() ? event.deltaY : event.deltaX;

    const paging = Math.abs(along) > Math.abs(across);

    if (gesture === null) {
      if (!paging) return;
      const start = { position: 0, time: event.timeStamp };
      gesture = { kind: "wheel", baseline: start, last: start };
      options.start();
    }

    view.clearTimeout(wheelTimer);
    wheelTimer = view.setTimeout(() => release(event.timeStamp), wheelIdle);

    if (!paging) return;

    if (event.cancelable) event.preventDefault();

    const unit =
      mode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : mode === WheelEvent.DOM_DELTA_PAGE
          ? options.size()
          : 1;

    sample(gesture, gesture.last.position - along * unit, event.timeStamp);
  };

  node.addEventListener("pointerdown", pointerDown, { signal });
  view.addEventListener("blur", options.cancelOnBlur ? cancel : clearPendingPointer, { signal });
  document.addEventListener("pointerdown", competingTouch, { signal, capture: true });
  document.addEventListener("pointermove", pointerMove, {
    signal,
    passive: false,
    capture: true,
  });
  document.addEventListener("pointerup", pointerUp, { signal, capture: true });
  document.addEventListener("pointercancel", pointerCancel, { signal, capture: true });
  node.addEventListener("lostpointercapture", lostCapture, { signal });
  node.addEventListener("click", click, { signal, capture: true });
  node.addEventListener("wheel", wheel, { signal, passive: false });

  return {
    reducedMotionChanges,
    /** Read the current preference even if the change notification is still pending. */
    prefersReducedMotion: () => view.matchMedia(reducedMotionQuery).matches,
    current: () => gesture,
    clear: clearGesture,
    dispose: () => {
      listening.abort();
      clearGesture();
    },
  };
}
