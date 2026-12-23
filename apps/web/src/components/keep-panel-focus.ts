import { Effect, Schema, Stream } from "effect";
import { Component, Mount } from "effect/ui";

/**
 * Return lost focus to a stable panel when a render removes or disables its focused control.
 * Pass the keys of visible, enabled controls so the mount can check after they change.
 * The fallback may also be a focusable ancestor of the monitored controls.
 */
export const KeepPanelFocus = Mount.make(
  "KeepPanelFocus",
  {
    args: { controls: Schema.Array(Schema.String), fallbackId: Schema.optionalKey(Schema.String) },
  },
  (root: HTMLElement, _, changes) =>
    Effect.gen(function* () {
      const document = root.ownerDocument;
      const window = document.defaultView;

      if (window === null) return Component.noop;

      const listeners = new AbortController();
      const { signal } = listeners;
      let focused: Element | null = null;
      let timer: number | undefined;

      const rememberFocus = () => {
        const active = document.activeElement;

        focused = root.contains(active) && active !== root ? active : null;
      };

      yield* Effect.acquireRelease(
        Effect.sync(() => {
          rememberFocus();
          document.addEventListener("focusin", rememberFocus, { signal });
          root.addEventListener(
            "focusout",
            () => {
              window.clearTimeout(timer);
              timer = window.setTimeout(rememberFocus, 0);
            },
            { signal },
          );
        }),
        () =>
          Effect.sync(() => {
            listeners.abort();
            window.clearTimeout(timer);
          }),
      );

      yield* Stream.runForEach(changes, ({ fallbackId }) =>
        Effect.sync(() => {
          const active = document.activeElement;

          if (
            focused !== null &&
            (!focused.isConnected || focused.matches(":disabled")) &&
            (active === document.body || active === focused) &&
            root.isConnected &&
            root.closest("[inert]") === null
          ) {
            const fallback = fallbackId === undefined ? null : document.getElementById(fallbackId);

            if (fallback !== null && root.contains(fallback)) fallback.focus();
            else if (fallback?.contains(root)) fallback.focus({ preventScroll: true });
            else root.focus({ preventScroll: true });
          }

          rememberFocus();
        }),
      );

      return Component.noop;
    }),
);
