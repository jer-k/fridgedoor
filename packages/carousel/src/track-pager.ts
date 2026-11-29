import { Mount } from "@effect/ui";
import { Effect, Queue, Schema, Stream } from "effect";
import {
  axisSign,
  dragOffset,
  rebaseOffset,
  recordSample,
  settleDuration,
  velocity,
} from "./gesture.ts";
import type { Sample } from "./gesture.ts";
import { PagerMessage, TrackPagerArgs } from "./pager-state.ts";

const TrackArgs = Schema.Struct(TrackPagerArgs);

type TrackArgs = typeof TrackArgs.Type;

interface Movement {
  base: number;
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

type Gesture = PointerGesture | WheelGesture;

const slop = 8;

const wheelIdle = 140;

const ignoresSwipe = "input, select, textarea, [contenteditable], [data-swipe-ignore]";

const touchOnly = "button, a, label";

const movementProperty = "--pager-movement";

const durationProperty = "--pager-settle-duration";

const resistanceProperty = "--pager-resistance";

/** Tracks viewport input and rebases the track transform when the controlled index changes. */
export const TrackPager = Mount.makeStream(
  "TrackPager",
  { args: TrackArgs },
  (node: HTMLElement, initial, changes) =>
    Stream.callback<PagerMessage>((queue) =>
      Effect.gen(function* () {
        const document = node.ownerDocument;
        const view = document.defaultView;
        const track = node.querySelector<HTMLElement>(':scope > [data-part="track"]');

        if (view === null || track === null) return;

        const listening = new AbortController();
        const { signal } = listening;
        const send = (message: PagerMessage) => Queue.offerUnsafe(queue, message);

        const motion = (value: "idle" | "swiping" | "settling") =>
          send(PagerMessage.ChangedMotion({ motion: value }));

        const reducedMotion = view.matchMedia("(prefers-reduced-motion: reduce)");
        let args = initial;
        let size = 0;
        let gesture: Gesture | null = null;
        let releaseSpeed: number | null = null;
        let settleTimer: number | undefined;
        let wheelTimer: number | undefined;
        let suppressClick = false;

        const horizontal = () => args.orientation === "horizontal";
        const sign = () => axisSign(args.orientation, args.direction);
        const duration = (ms: number) => track.style.setProperty(durationProperty, `${ms}ms`);

        const write = (offset: number, resistance = 0) => {
          track.style.setProperty(movementProperty, `${offset * 100}%`);
          track.style.setProperty(resistanceProperty, String(resistance));
        };

        const stopSettle = () => {
          view.clearTimeout(settleTimer);
          settleTimer = undefined;
          duration(0);
        };

        const visibleOffset = () => {
          const transform = view.getComputedStyle(track).getPropertyValue("transform");

          if (!size || transform === "none") return 0;
          const matrix = new DOMMatrixReadOnly(transform);

          return (horizontal() ? matrix.m41 : matrix.m42) / size;
        };

        /** Commit the start position before enabling the single transform transition. */
        const settle = (from: number, speed: number) => {
          stopSettle();

          if (reducedMotion.matches || Math.abs(from) < 0.001) {
            write(0);
            motion("idle");

            return;
          }

          write(from);
          view.getComputedStyle(track).getPropertyValue("transform");
          const ms = settleDuration(speed);
          duration(ms);
          write(0);
          motion("settling");
          settleTimer = view.setTimeout(() => {
            stopSettle();
            motion("idle");
          }, ms + 32);
        };

        const animateGesture = (g: Gesture) => {
          const delta = g.last.position / Math.max(1, size);
          const { offset, resistance } = dragOffset(args, delta, sign());
          const startWeight = Math.max(0, 1 - Math.abs(delta));
          write(offset + startWeight * g.base, resistance);
        };

        const measure = () => {
          size = horizontal() ? node.clientWidth : node.clientHeight;

          if (gesture?.kind === "wheel" || gesture?.active) animateGesture(gesture);
        };

        const observer = new ResizeObserver(measure);

        const active = (g: Gesture) => {
          g.base = visibleOffset();
          stopSettle();
          write(g.base);
          motion("swiping");
        };

        const sample = (g: Gesture, position: number, time: number) => {
          const next = { position, time };
          g.baseline = recordSample(g.baseline, g.last, next);
          g.last = next;
          animateGesture(g);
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

          if (g === null || (g.kind === "swipe" && !g.active)) return;
          settle(visibleOffset(), 0);
        };

        const clearPendingPointer = () => {
          if (gesture?.kind === "swipe" && !gesture.active) clearGesture();
        };

        const release = (time: number) => {
          const g = clearGesture();

          if (g === null || (g.kind === "swipe" && !g.active)) return;

          const speed = velocity(g.baseline, g.last, time);
          releaseSpeed = speed;
          send(
            PagerMessage.ReleasedGesture({
              index: args.index,
              displacement: g.last.position / Math.max(1, size),
              velocity: speed,
              reason: g.kind,
            }),
          );
        };

        const ownTarget = (event: Event) =>
          event.target instanceof Element && event.target.closest("[data-pager-viewport]") === node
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
            releaseSpeed !== null ||
            event.defaultPrevented ||
            (mouse && !args.mouse) ||
            target.closest(ignoresSwipe) !== null ||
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
            base: 0,
            baseline: start,
            last: start,
          };
        };

        const pointerMove = (event: PointerEvent) => {
          const g = gesture;

          if (g?.kind !== "swipe" || g.id !== event.pointerId) return;
          const dx = event.clientX - g.x;
          const dy = event.clientY - g.y;
          const along = horizontal() ? dx : dy;
          const across = horizontal() ? dy : dx;

          if (!g.active) {
            if (g.mouse && (event.buttons & 1) === 0) {
              clearGesture();

              return;
            }

            if (Math.max(Math.abs(along), Math.abs(across)) < slop) return;

            if (Math.abs(along) <= Math.abs(across) || selected()) {
              clearGesture();

              return;
            }

            node.setPointerCapture(g.id);
            g.active = true;
            suppressClick = true;
            active(g);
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
            !args.wheel ||
            event.ctrlKey ||
            event.defaultPrevented ||
            ownTarget(event) === null ||
            gesture?.kind === "swipe" ||
            releaseSpeed !== null
          )
            return;
          const mode = event.deltaMode;
          const along = horizontal() ? event.deltaX : event.deltaY;
          const across = horizontal() ? event.deltaY : event.deltaX;

          const paging = Math.abs(along) > Math.abs(across);

          if (gesture === null) {
            if (!paging) return;
            const start = { position: 0, time: event.timeStamp };
            gesture = { kind: "wheel", base: 0, baseline: start, last: start };
            active(gesture);
          }

          view.clearTimeout(wheelTimer);
          wheelTimer = view.setTimeout(() => release(event.timeStamp), wheelIdle);

          if (!paging) return;

          if (event.cancelable) event.preventDefault();

          const unit =
            mode === WheelEvent.DOM_DELTA_LINE ? 16 : mode === WheelEvent.DOM_DELTA_PAGE ? size : 1;

          sample(gesture, gesture.last.position - along * unit, event.timeStamp);
        };

        /** Rebase the visible transform into the newly rendered page positions. */
        const syncArgs = (next: TrackArgs) => {
          const previousIndex = args.index;
          const step = next.index - previousIndex;

          const geometryChanged =
            next.orientation !== args.orientation || next.direction !== args.direction;

          const handsOff =
            (gesture?.kind === "swipe" && gesture.mouse && !next.mouse) ||
            (args.wheel && !next.wheel && gesture?.kind === "wheel");

          const acknowledged = next.revision !== args.revision;
          args = next;

          if (geometryChanged || step !== 0 || handsOff) clearGesture();
          const jumped = Math.abs(step) > 1;

          if (geometryChanged || jumped) {
            stopSettle();
            write(0);
            measure();
            motion("idle");
          } else if (step !== 0 || (acknowledged && releaseSpeed !== null) || handsOff) {
            const offset = visibleOffset();

            const from =
              step === 0
                ? offset
                : rebaseOffset(offset, step, sign(), next.pagesBefore, next.pagesAfter);

            settle(from, releaseSpeed ?? 0);
          } else if (gesture?.kind === "wheel" || gesture?.active) {
            animateGesture(gesture);
          }

          if (acknowledged || step !== 0) {
            releaseSpeed = null;
            send(
              PagerMessage.PresentedPage({
                index: next.index,
                revision: next.revision,
                previousIndex,
              }),
            );
          }
        };

        yield* Effect.acquireRelease(
          Effect.sync(() => {
            node.addEventListener("pointerdown", pointerDown, { signal });
            view.addEventListener("blur", clearPendingPointer, { signal });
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
            observer.observe(node);
            measure();
          }),
          () =>
            Effect.sync(() => {
              listening.abort();
              observer.disconnect();
              clearGesture();
              view.clearTimeout(settleTimer);
              track.style.removeProperty(movementProperty);
              track.style.removeProperty(resistanceProperty);
              track.style.removeProperty(durationProperty);
            }),
        );
        yield* Stream.runForEach(changes, (next) => Effect.sync(() => syncArgs(next))).pipe(
          Effect.forkScoped,
        );
      }),
    ),
);
