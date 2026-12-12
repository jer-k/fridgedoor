import { Effect, Queue, Schema, Stream } from "effect";
import { Mount } from "effect/ui";
import { axisSign } from "./internal/gesture.ts";
import { trackSwipe } from "./internal/swipe.ts";
import type { Gesture } from "./internal/swipe.ts";

const Direction = Schema.Literals(["ltr", "rtl"]);

const RevealWidth = Schema.Finite.check(Schema.isGreaterThan(0));

/** Controlled disclosure, action tray width in pixels, and optional input settings. */
export const SwipeActionsProps = Schema.Struct({
  open: Schema.Boolean,
  revealWidth: RevealWidth,
  direction: Schema.optional(Direction),
  mouse: Schema.optional(Schema.Boolean),
});

/** Props for one controlled swipe-to-reveal row. */
export type SwipeActionsProps = typeof SwipeActionsProps.Type;

/** Space kept for the foreground when the viewport can fit it beside the tray. */
export const swipeActionsContentReserve = 120;

const revealProperty = "--swipe-actions-reveal";

/** Tracks viewport dragging and restores the toggle focus when the action tray closes. */
export const TrackSwipeActions = Mount.makeStream(
  "TrackSwipeActions",
  { args: SwipeActionsProps },
  (node: HTMLElement, initial, changes) =>
    Stream.callback<boolean>((queue) =>
      Effect.gen(function* () {
        const view = node.ownerDocument.defaultView;
        const root = node.parentElement;
        const actions = node.querySelector<HTMLElement>(':scope > [data-part="actions"]');

        if (view === null || root === null || actions === null) return;

        let args = initial;
        let sign = 1;
        let blurredOnClose = false;
        const listening = new AbortController();

        const width = () => {
          const available = node.clientWidth;

          return Math.min(
            args.revealWidth,
            Math.max(available / 2, available - swipeActionsContentReserve),
          );
        };

        const reset = () => {
          node.removeAttribute("data-swiping");
          node.style.removeProperty(revealProperty);
        };

        const move = (gesture: Gesture) => {
          const limit = width();
          const start = args.open ? limit : 0;
          const position = start - gesture.last.position * sign;
          node.style.setProperty(revealProperty, `${Math.max(0, Math.min(position, limit))}px`);
        };

        const swipe = yield* Effect.acquireRelease(
          Effect.sync(() => {
            actions.addEventListener(
              "focusout",
              ({ relatedTarget }) => {
                blurredOnClose = relatedTarget === null && actions.hasAttribute("inert");
              },
              { signal: listening.signal },
            );

            return trackSwipe(node, view, {
              horizontal: () => true,
              size: width,
              mouse: () => args.mouse === true,
              wheel: () => false,
              blocked: () => width() === 0,
              ignoresTarget: (target) =>
                actions.contains(target) &&
                (!args.open || actions.scrollWidth > actions.clientWidth),
              cancelOnBlur: true,
              candidate: () => {
                sign = axisSign(
                  "horizontal",
                  view.getComputedStyle(node).direction === "rtl" ? "rtl" : "ltr",
                );
              },
              start: () => node.setAttribute("data-swiping", ""),
              move,
              cancel: reset,
              release: (gesture) => {
                const towardOtherSnap = gesture.last.position * sign * (args.open ? 1 : -1);
                const limit = width();
                reset();

                if (limit > 0 && towardOtherSnap >= limit / 2) {
                  Queue.offerUnsafe(queue, !args.open);
                }
              },
            });
          }),
          (swipe) =>
            Effect.sync(() => {
              listening.abort();
              swipe.dispose();
              reset();
            }),
        );

        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            if (
              next.open === args.open &&
              next.direction === args.direction &&
              next.revealWidth === args.revealWidth &&
              next.mouse === args.mouse
            )
              return;

            const restoreFocus =
              args.open && !next.open && (blurredOnClose || actions.matches(":focus-within"));

            args = next;
            blurredOnClose = false;
            swipe.clear();
            reset();

            if (restoreFocus) {
              root
                .querySelector<HTMLButtonElement>(':scope > [data-part="toggle"]')
                ?.focus({ preventScroll: true });
            }
          }),
        ).pipe(Effect.forkScoped);
      }),
    ),
);
