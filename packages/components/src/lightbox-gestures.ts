import { recordSample, velocity } from "./internal/gesture.ts";
import type { Sample } from "./internal/gesture.ts";
import { clampPosition, glide, unbandPosition } from "./internal/momentum.ts";
import { boundPan, panLimits, shouldDismiss, zoomPan } from "./lightbox-math.ts";
import type { Point, Size } from "./lightbox-math.ts";
import { LightboxMessage } from "./lightbox-state.ts";
import type { ZoomAction } from "./lightbox-state.ts";

const center = { x: 0, y: 0 };

interface Photo {
  readonly id: string;
  readonly node: HTMLElement;
  readonly fitted: Size;
  readonly viewport: DOMRect;
  readonly limit: number;
}

interface Pointer {
  readonly id: number;
  readonly start: Point;
  readonly time: number;
  readonly touch: boolean;
  at: Point;
}

interface Drag {
  readonly kind: "pan" | "dismiss";
  readonly start: Point;
  readonly origin: Point;
  x: Sample;
  y: Sample;
  baselineX: Sample;
  baselineY: Sample;
}

const midpoint = (a: Point, b: Point): Point => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

const pointerAt = (event: MouseEvent): Point => ({ x: event.clientX, y: event.clientY });

const relativeTo = (point: Point, area: DOMRect): Point => ({
  x: point.x - area.left - area.width / 2,
  y: point.y - area.top - area.height / 2,
});

const editable = "input, select, textarea, [contenteditable], [role=textbox]";

/** Attach photo gestures until the popup closes or unmounts. */
export function lightboxGestures(
  popup: HTMLElement,
  root: HTMLElement,
  viewport: HTMLElement,
  view: Window,
  reduced: () => boolean,
  send: (message: LightboxMessage) => void,
  page: (step: number) => void,
) {
  const listening = new AbortController();
  const { signal } = listening;
  const pointers = new Map<number, Pointer>();
  const captured = new Set<number>();
  let photo: Photo | null = null;
  let scale = 1;
  let pan = center;
  let dismiss = 0;
  let drag: Drag | null = null;
  let mode: "pending" | "horizontal" | "drag" | "blocked" = "pending";

  let pinch: {
    first: Pointer;
    second: Pointer;
    focal: Point;
    distance: number;
    scale: number;
    pan: Point;
  } | null = null;

  let tap: { at: Point; time: number } | null = null;
  let lastTouch = -Infinity;
  let suppressClickFor: number | null = null;
  let frame: number | undefined;
  let wheelEnd: number | undefined;

  const stop = () => {
    if (frame !== undefined) view.cancelAnimationFrame(frame);
    frame = undefined;
    view.clearTimeout(wheelEnd);
    wheelEnd = undefined;
  };

  const capture = (id: number) => {
    viewport.setPointerCapture(id);
    captured.add(id);
  };

  const clearPointers = () => {
    pointers.clear();
    drag = null;
    pinch = null;
    mode = "pending";

    for (const id of captured) {
      if (viewport.hasPointerCapture(id)) viewport.releasePointerCapture(id);
    }

    captured.clear();
  };

  const paint = () => {
    if (photo === null) return;
    photo.node.style.setProperty("--lightbox-zoom", String(scale));
    photo.node.style.setProperty("--lightbox-pan-x", pan.x + "px");
    photo.node.style.setProperty("--lightbox-pan-y", pan.y + "px");
    photo.node.style.setProperty("--lightbox-dismiss-y", dismiss + "px");
    root.style.setProperty(
      "--lightbox-dismiss-progress",
      String(Math.min(1, dismiss / (photo.viewport.height * 0.6))),
    );
    popup.toggleAttribute("data-zoomed", scale > 1);
    viewport.toggleAttribute("data-carousel-gestures-disabled", scale > 1);
  };

  const report = () => {
    if (photo !== null)
      send(LightboxMessage.SettledZoom({ id: photo.id, scale, limit: photo.limit }));
  };

  const reset = () => {
    stop();
    clearPointers();
    tap = null;
    suppressClickFor = null;
    scale = 1;
    pan = center;
    dismiss = 0;
    paint();
  };

  const zoom = (next: number, point: Point) => {
    if (photo === null) return;
    const focal = relativeTo(point, photo.viewport);
    const limited = clampPosition(next, { min: 1, max: photo.limit });
    pan = boundPan(
      zoomPan(pan, limited / scale, focal, focal),
      photo.fitted,
      photo.viewport,
      limited,
    );
    scale = limited;
    dismiss = 0;
    paint();
  };

  const shortcut = (action: typeof ZoomAction.Type) => {
    if (photo === null) return;
    stop();

    zoom({ reset: 1, in: scale * 1.5, out: scale / 1.5 }[action], {
      x: photo.viewport.left + photo.viewport.width / 2,
      y: photo.viewport.top + photo.viewport.height / 2,
    });
    report();
  };

  const toggle = (point: Point) => {
    stop();
    zoom(scale > 1 ? 1 : 2, point);
    report();
  };

  const animate = (duration: number, draw: (elapsed: number) => void, finished: () => void) => {
    stop();

    if (duration <= 0 || reduced()) {
      draw(duration);
      finished();

      return;
    }

    const start = view.performance.now();

    const tick = (now: number) => {
      const elapsed = reduced() ? duration : Math.min(duration, Math.max(0, now - start));
      draw(elapsed);

      if (elapsed < duration) frame = view.requestAnimationFrame(tick);
      else {
        frame = undefined;
        finished();
      }
    };

    frame = view.requestAnimationFrame(tick);
  };

  const returnToFit = () => {
    const from = dismiss;
    animate(
      from > 0 ? 200 : 0,
      (time) => {
        dismiss = from * (1 - time / 200) ** 3;
        paint();
      },
      () => {},
    );
  };

  const beginDrag = (kind: Drag["kind"], pointer: Pointer) => {
    mode = "drag";
    const x = { position: pointer.start.x, time: pointer.time };
    const y = { position: pointer.start.y, time: pointer.time };
    let origin = pan;

    if (kind === "pan" && photo !== null) {
      const limits = panLimits(photo.fitted, photo.viewport, scale);
      origin = {
        x: unbandPosition(pan.x, limits.x, photo.viewport.width * 0.35),
        y: unbandPosition(pan.y, limits.y, photo.viewport.height * 0.35),
      };
    }

    drag = { kind, start: pointer.start, origin, x, y, baselineX: x, baselineY: y };
  };

  const moveDrag = (event: PointerEvent, at: Point) => {
    if (drag === null || photo === null) return;
    const x = { position: at.x, time: event.timeStamp };
    const y = { position: at.y, time: event.timeStamp };
    drag.baselineX = recordSample(drag.baselineX, drag.x, x);
    drag.baselineY = recordSample(drag.baselineY, drag.y, y);
    drag.x = x;
    drag.y = y;
    const dx = x.position - drag.start.x;
    const dy = y.position - drag.start.y;

    if (drag.kind === "dismiss") {
      dismiss = Math.max(0, dy);
    } else {
      pan = boundPan(
        { x: drag.origin.x + dx, y: drag.origin.y + dy },
        photo.fitted,
        photo.viewport,
        scale,
        true,
      );
    }

    paint();
  };

  const settlePan = (speedX: number, speedY: number) => {
    if (photo === null) return;
    const { x, y } = panLimits(photo.fitted, photo.viewport, scale);
    const horizontal = glide(pan.x, x.max > 0 ? speedX : 0, photo.viewport.width, x);
    const vertical = glide(pan.y, y.max > 0 ? speedY : 0, photo.viewport.height, y);

    animate(
      Math.max(horizontal.duration, vertical.duration),
      (elapsed) => {
        pan = { x: horizontal.at(elapsed), y: vertical.at(elapsed) };
        paint();
      },
      report,
    );
  };

  const finishDrag = (time: number, cancelled: boolean) => {
    if (drag === null || photo === null) return;
    const speedY = cancelled ? 0 : velocity(drag.baselineY, drag.y, time);

    if (drag.kind === "dismiss") {
      if (!cancelled && shouldDismiss(dismiss, speedY, photo.viewport.height))
        send(LightboxMessage.SwipedDown());
      returnToFit();

      return;
    }

    settlePan(cancelled ? 0 : velocity(drag.baselineX, drag.x, time), speedY);
  };

  const hit = (event: Event) =>
    photo !== null &&
    event.target instanceof Element &&
    viewport.contains(event.target) &&
    event.target.closest("[data-swipe-ignore], " + editable + ", button, a") === null;

  const down = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const touch = event.pointerType === "touch";

    if (event.isPrimary) {
      suppressClickFor = null;
      clearPointers();
    }

    if (
      !hit(event) ||
      photo === null ||
      pinch !== null ||
      mode === "blocked" ||
      (pointers.size === 0 && touch && !event.isPrimary)
    )
      return;

    stop();

    const at = pointerAt(event);
    const pointer = { id: event.pointerId, start: at, time: event.timeStamp, at, touch };
    pointers.set(event.pointerId, pointer);

    if (pointers.size === 2) {
      const [first, second] = pointers.values();

      if (first === undefined || second === undefined) return;

      mode = "blocked";
      dismiss = 0;
      tap = null;
      pinch = {
        first,
        second,
        focal: relativeTo(midpoint(first.at, second.at), photo.viewport),
        distance: Math.max(1, distance(first.at, second.at)),
        scale,
        pan,
      };
      capture(first.id);
      capture(second.id);
      paint();
    } else if (pointers.size === 1 && scale > 1) {
      event.preventDefault();
    }
  };

  const move = (event: PointerEvent) => {
    const pointer = pointers.get(event.pointerId);

    if (pointer === undefined || photo === null) return;
    pointer.at = pointerAt(event);

    if (pinch !== null) {
      const { first, second } = pinch;
      const focal = relativeTo(midpoint(first.at, second.at), photo.viewport);
      scale = clampPosition((pinch.scale * distance(first.at, second.at)) / pinch.distance, {
        min: 1,
        max: photo.limit,
      });
      pan = boundPan(
        zoomPan(pinch.pan, scale / pinch.scale, pinch.focal, focal),
        photo.fitted,
        photo.viewport,
        scale,
      );
      paint();

      return;
    }

    if (mode === "pending") {
      const dx = pointer.at.x - pointer.start.x;
      const dy = pointer.at.y - pointer.start.y;

      if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;

      if (scale === 1 && Math.abs(dx) >= Math.abs(dy)) {
        mode = "horizontal";
        tap = null;

        return;
      }

      beginDrag(scale > 1 ? "pan" : "dismiss", pointer);
      capture(pointer.id);
      suppressClickFor = pointer.id;
      tap = null;
    }

    if (mode === "drag") {
      event.preventDefault();
      moveDrag(event, pointer.at);
    }
  };

  const end = (event: PointerEvent) => {
    const pointer = pointers.get(event.pointerId);

    if (pointer === undefined) return;
    const cancelled = event.type !== "pointerup";
    pointers.delete(pointer.id);
    captured.delete(pointer.id);

    if (pointer.touch) lastTouch = event.timeStamp;

    if (cancelled && suppressClickFor === pointer.id) suppressClickFor = null;

    if (pinch !== null) {
      pinch = null;
      report();
    } else if (mode === "drag") {
      finishDrag(event.timeStamp, cancelled);
    } else if (mode === "pending") {
      if (dismiss > 0) returnToFit();
      else if (scale > 1) settlePan(0, 0);

      if (pointer.touch && !cancelled) {
        const at = pointerAt(event);

        if (tap !== null && event.timeStamp - tap.time < 330 && distance(at, tap.at) < 28) {
          tap = null;
          suppressClickFor = pointer.id;
          toggle(at);
        } else {
          tap = { at, time: event.timeStamp };
        }
      }
    }

    if (!cancelled && mode === "blocked") suppressClickFor = pointer.id;

    if (pointers.size === 0) clearPointers();
  };

  const leave = (event: PointerEvent) => {
    if (event.pointerType === "mouse" && !captured.has(event.pointerId)) clearPointers();
  };

  const click = (event: MouseEvent) => {
    if (
      suppressClickFor === null ||
      event.detail === 0 ||
      (event instanceof PointerEvent && event.pointerId !== suppressClickFor)
    )
      return;
    suppressClickFor = null;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  const doubleClick = (event: MouseEvent) => {
    if (event.timeStamp - lastTouch > 400 && hit(event)) toggle(pointerAt(event));
  };

  const wheel = (event: WheelEvent) => {
    if (!hit(event)) return;

    if (event.ctrlKey || scale > 1) event.preventDefault();

    if (!event.ctrlKey || pointers.size > 0 || photo === null) return;
    stop();

    const unit = [1, 16, photo.viewport.height][event.deltaMode] ?? 1;
    zoom(scale * Math.exp((-event.deltaY * unit) / 250), pointerAt(event));
    wheelEnd = view.setTimeout(() => {
      wheelEnd = undefined;
      report();
    }, 120);
  };

  const keydown = (event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      (event.target instanceof Element && event.target.closest(editable) !== null)
    )
      return;

    switch (event.key) {
      case "+":
      case "=":
        shortcut("in");
        break;
      case "-":
        shortcut("out");
        break;
      case "0":
        shortcut("reset");
        break;
      case "ArrowLeft":
        page(-1);
        break;
      case "ArrowRight":
        page(1);
        break;
      default:
        return;
    }

    event.preventDefault();
  };

  popup.addEventListener("pointerdown", down, { signal, capture: true });
  popup.addEventListener("pointermove", move, { signal, capture: true, passive: false });
  popup.addEventListener("pointerup", end, { signal, capture: true });
  popup.addEventListener("pointercancel", end, { signal, capture: true });
  viewport.addEventListener("pointerleave", leave, { signal });
  popup.addEventListener("click", click, { signal, capture: true });
  viewport.addEventListener("dragstart", (event) => event.preventDefault(), { signal });
  popup.addEventListener("dblclick", doubleClick, { signal });
  popup.addEventListener("wheel", wheel, { signal, capture: true, passive: false });
  popup.addEventListener("keydown", keydown, { signal });

  return {
    refresh: (next: Photo | null) => {
      if (photo?.node !== next?.node) reset();
      photo = next;

      if (next === null) return;
      scale = Math.min(scale, next.limit);
      pan = boundPan(pan, next.fitted, next.viewport, scale);
      paint();
      report();
    },
    shortcut,
    dispose: () => {
      listening.abort();
      viewport.removeAttribute("data-carousel-gestures-disabled");
      stop();
      clearPointers();
    },
  };
}
