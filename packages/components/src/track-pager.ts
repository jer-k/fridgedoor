import { Mount } from "effect/ui";
import { Effect, Queue, Schema, Stream } from "effect";
import { axisSign, dragOffset, rebaseOffset, settleDuration } from "./internal/gesture.ts";
import { isSwiping, trackSwipe } from "./internal/swipe.ts";
import type { Gesture } from "./internal/swipe.ts";
import { PagerMessage, TrackPagerArgs } from "./pager-state.ts";

const TrackArgs = Schema.Struct(TrackPagerArgs);

type TrackArgs = typeof TrackArgs.Type;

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
        const view = node.ownerDocument.defaultView;
        const track = node.querySelector<HTMLElement>(':scope > [data-part="track"]');

        if (view === null || track === null) return;

        const send = (message: PagerMessage) => Queue.offerUnsafe(queue, message);

        const motion = (value: "idle" | "swiping" | "settling") =>
          send(PagerMessage.ChangedMotion({ motion: value }));

        let args = initial;
        let size = 0;
        let gestureBase = 0;
        let releaseSpeed: number | null = null;
        let settleTimer: number | undefined;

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

          if (swipe.prefersReducedMotion() || Math.abs(from) < 0.001) {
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
          write(offset + startWeight * gestureBase, resistance);
        };

        const measure = () => {
          size = horizontal() ? node.clientWidth : node.clientHeight;

          const gesture = swipe.current();

          if (isSwiping(gesture)) animateGesture(gesture);
        };

        const observer = new ResizeObserver(measure);

        const swipe = trackSwipe(node, view, {
          horizontal,
          size: () => size,
          mouse: () => args.mouse,
          wheel: () => args.wheel,
          blocked: () => releaseSpeed !== null,
          start: () => {
            gestureBase = visibleOffset();
            stopSettle();
            write(gestureBase);
            motion("swiping");
          },
          move: animateGesture,
          cancel: () => settle(visibleOffset(), 0),
          release: (gesture, speed) => {
            releaseSpeed = speed;
            send(
              PagerMessage.ReleasedGesture({
                index: args.index,
                displacement: gesture.last.position / Math.max(1, size),
                velocity: speed,
                reason: gesture.kind,
              }),
            );
          },
        });

        /** Rebase the visible transform into the newly rendered page positions. */
        const syncArgs = (next: TrackArgs) => {
          const previousIndex = args.index;
          const step = next.index - previousIndex;

          const geometryChanged =
            next.orientation !== args.orientation || next.direction !== args.direction;

          const gesture = swipe.current();

          const handsOff =
            (gesture?.kind === "swipe" && gesture.mouse && !next.mouse) ||
            (args.wheel && !next.wheel && gesture?.kind === "wheel");

          const acknowledged = next.revision !== args.revision;
          args = next;

          if (geometryChanged || step !== 0 || handsOff) swipe.clear();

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
          } else if (isSwiping(gesture)) {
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
            observer.observe(node);
            measure();
          }),
          () =>
            Effect.sync(() => {
              swipe.dispose();
              observer.disconnect();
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
