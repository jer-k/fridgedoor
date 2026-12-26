import { Effect } from "effect";
import { Component, Mount } from "effect/ui";

/**
 * Keep focus on a task's menu button when a render moves its row, as after "Move up" or a change
 * from another device. A press or a focus move elsewhere lets it go.
 */
export const KeepTaskMenuFocus = Mount.make("KeepTaskMenuFocus", {}, (board: HTMLElement) =>
  Effect.gen(function* () {
    const document = board.ownerDocument;
    const listeners = new AbortController();
    const options = { capture: true, signal: listeners.signal };
    let buttonId: string | null = null;

    const follow = (event: Event) => {
      const menu =
        event.target instanceof Element
          ? event.target.closest('[data-part="task-slot-menu"]')
          : null;

      if (menu === null) buttonId = null;
      else if (event.type === "focusin") buttonId = menu.querySelector("button")?.id ?? null;
    };

    const observer = new MutationObserver(() => {
      if (buttonId === null || document.activeElement !== document.body) return;
      const button = document.getElementById(buttonId);

      if (button !== null && button.getAttribute("aria-expanded") !== "true") {
        button.focus({ preventScroll: true });
      }
    });

    yield* Effect.acquireRelease(
      Effect.sync(() => {
        document.addEventListener("focusin", follow, options);
        document.addEventListener("pointerdown", follow, options);
        observer.observe(board, { subtree: true, childList: true });
      }),
      () =>
        Effect.sync(() => {
          observer.disconnect();
          listeners.abort();
        }),
    );

    return Component.noop;
  }),
);
