import { Effect } from "effect";
import { Component, Mount } from "effect/ui";

/**
 * The library `Select` takes no ref, so a form focuses the element around its
 * field, which needs `tabindex="-1"`. This Mount passes that focus on to the
 * select, whether it arrived before or after the Mount.
 */
export const ForwardToSelect = Mount.make(
  "ForwardToCalendarSelect",
  { args: {} },
  (node: HTMLElement) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const forward = () => {
          if (node.ownerDocument.activeElement === node) node.querySelector("button")?.focus();
        };

        node.addEventListener("focusin", forward);
        forward();

        return forward;
      }),
      (forward) => Effect.sync(() => node.removeEventListener("focusin", forward)),
    ).pipe(Effect.as(Component.noop)),
);
