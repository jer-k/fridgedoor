import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";

export const KeepFocusThroughMove = Mount.make(
  "KeepFocusThroughMove",
  { args: { restoreInputImmediately: Schema.optionalKey(Schema.Boolean) } },
  (node: HTMLElement, { restoreInputImmediately }) =>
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

        if (
          restoreInputImmediately &&
          document.activeElement === document.body &&
          focused instanceof window.HTMLInputElement &&
          focused.isConnected &&
          dialog.contains(focused) &&
          !dialog.inert
        ) {
          focused.focus({ preventScroll: true });

          return;
        }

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

          if (restoreInputImmediately)
            dialog.addEventListener(
              "focusout",
              ({ target }) => {
                if (!(target instanceof window.HTMLInputElement)) return;

                window.queueMicrotask(() =>
                  window.queueMicrotask(() => {
                    if (focused === target && document.activeElement !== target) focused = null;
                  }),
                );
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
