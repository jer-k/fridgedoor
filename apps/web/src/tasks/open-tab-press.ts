import { Effect, Queue, Stream } from "effect";
import { Mount } from "effect/ui";

/**
 * Reports a press on the tab that is already open, which the tabs keep to
 * themselves. It listens before the tabs do, so the answer is the selection the
 * person saw. A click covers taps, Enter and Space.
 */
export const TrackOpenTabPress = Mount.makeStream("TrackOpenTabPress", {}, (root: HTMLElement) =>
  Stream.callback<void>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const listeners = new AbortController();

        root.addEventListener(
          "click",
          ({ target }) => {
            if (
              target instanceof Element &&
              target.closest("[role=tab][aria-selected=true]") !== null
            )
              Queue.offerUnsafe(queue, undefined);
          },
          { capture: true, signal: listeners.signal },
        );

        return listeners;
      }),
      (listeners) => Effect.sync(() => listeners.abort()),
    ),
  ),
);
