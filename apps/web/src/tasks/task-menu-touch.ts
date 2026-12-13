import { Effect, Queue, Stream } from "effect";
import { Mount } from "effect/ui";

export const taskMenuTouchAttribute = "data-task-menu-touch";

/** Chromium still delivers a native tap after 15 CSS pixels of finger drift. */
const tapSlop = 16;

/**
 * Release on the original menu item even when a live update moves it. Listen
 * on the original target in case it detaches and on the document in case the
 * browser retargets the release. Cancelling touchend suppresses the native click.
 * The stored choice includes the observed revisions for a completion action.
 */
export const TrackTaskMenuTouch = Mount.makeStream("TrackTaskMenuTouch", {}, (board: HTMLElement) =>
  Stream.callback<string>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const listeners = new AbortController();
        let press: AbortController | null = null;

        const clear = () => {
          press?.abort();
          press = null;
        };

        const start = (event: TouchEvent) => {
          const touch = event.touches[0];
          const target = event.target;

          if (event.touches.length !== 1 || touch === undefined) return;
          clear();

          if (event.defaultPrevented || !(target instanceof HTMLElement)) return;

          const item = target.closest(`[${taskMenuTouchAttribute}]`);
          const choice = item?.getAttribute(taskMenuTouchAttribute);

          if (item == null || choice == null) return;

          const interaction = new AbortController();
          const { signal } = interaction;
          const document = board.ownerDocument;
          let cancelled = item.getAttribute("aria-disabled") === "true";

          press = interaction;

          const cancel = () => {
            cancelled = true;
          };

          const moved = (current: Touch) =>
            Math.hypot(current.clientX - touch.clientX, current.clientY - touch.clientY) > tapSlop;

          const end = (event: TouchEvent) => {
            const release = Array.from(event.changedTouches).find(
              ({ identifier }) => identifier === touch.identifier,
            );

            if (release === undefined) return;
            clear();

            if (event.defaultPrevented || !event.cancelable) return;
            event.preventDefault();

            if (
              !cancelled &&
              event.touches.length === 0 &&
              !moved(release) &&
              board.contains(item) &&
              item.getAttribute(taskMenuTouchAttribute) === choice &&
              item.getAttribute("aria-disabled") !== "true"
            ) {
              Queue.offerUnsafe(queue, choice);
            }
          };

          document.addEventListener(
            "touchstart",
            (next) => {
              if (next.touches.length === 1) clear();
              else cancel();
            },
            { capture: true, passive: true, signal },
          );
          target.addEventListener("contextmenu", cancel, { signal });
          target.addEventListener(
            "touchmove",
            (event) => {
              const current = event.touches[0];

              if (current !== undefined && moved(current)) cancel();
            },
            { passive: true, signal },
          );
          target.addEventListener("touchcancel", clear, { passive: true, signal });
          document.addEventListener("touchcancel", clear, { capture: true, passive: true, signal });
          target.addEventListener("touchend", end, { passive: false, signal });
          document.addEventListener("touchend", end, { capture: true, passive: false, signal });
        };

        board.addEventListener("touchstart", start, { passive: true, signal: listeners.signal });

        return () => {
          clear();
          listeners.abort();
        };
      }),
      (cleanup) => Effect.sync(cleanup),
    ),
  ),
);
