import { Effect } from "effect";
import { Component, Mount } from "effect/ui";

/**
 * Put focus back where it was in a dialog after the page moves it, as when a
 * peer reorders or hides Today's widgets. A move drops focus to the page, and
 * the library's dialog and fields can't mark one to take it again. Focus that
 * leaves any other way, such as by closing an on-screen keyboard, is left
 * alone. Mount it on an element inside the dialog.
 */
export const KeepFocusThroughMove = Mount.make(
  "KeepFocusThroughMove",
  { args: {} },
  (node: HTMLElement) =>
    Effect.gen(function* () {
      const document = node.ownerDocument;
      const window = document.defaultView;
      const dialog = node.closest<HTMLElement>('[role="dialog"]');

      if (window === null || dialog === null) return Component.noop;

      const listeners = new AbortController();
      let focused: HTMLElement | null = null;
      let frame: number | undefined;

      const restore = () => {
        const active = document.activeElement;

        if (focused?.isConnected === true && (active === document.body || active === dialog))
          focused.focus({ preventScroll: true });
      };

      const moves = new window.MutationObserver((records) => {
        const moved = records.some(({ removedNodes }) =>
          Array.from(removedNodes).some((removed) => removed.contains(dialog)),
        );

        if (!moved) return;

        window.cancelAnimationFrame(frame ?? 0);
        frame = window.requestAnimationFrame(restore);
      });

      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const active = document.activeElement;

          if (active instanceof window.HTMLElement && dialog.contains(active)) focused = active;

          dialog.addEventListener(
            "focusin",
            ({ target }) => {
              if (target instanceof window.HTMLElement) focused = target;
            },
            { signal: listeners.signal },
          );
          moves.observe(document.body, { childList: true, subtree: true });
        }),
        () =>
          Effect.sync(() => {
            listeners.abort();
            moves.disconnect();
            window.cancelAnimationFrame(frame ?? 0);
          }),
      );

      return Component.noop;
    }),
);
