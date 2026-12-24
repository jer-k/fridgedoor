import { Effect } from "effect";
import { Component, Mount } from "effect/ui";

/**
 * The library `Select` takes no ref, so a page focuses the element around its
 * field, which needs `tabindex="-1"`. This Mount passes that focus on to the
 * select. The library draws the box again when it turns on or off, possibly
 * after focus reached the wrapper, so this watches for it.
 */
export const ForwardToSelect = Mount.make("ForwardToSelect", { args: {} }, (node: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const forward = () => {
        if (node.ownerDocument.activeElement === node) node.querySelector("button")?.focus();
      };

      const drawn = new MutationObserver(forward);

      node.addEventListener("focusin", forward);
      drawn.observe(node, { childList: true, subtree: true, attributeFilter: ["disabled"] });
      forward();

      return { forward, drawn };
    }),
    ({ forward, drawn }) =>
      Effect.sync(() => {
        drawn.disconnect();
        node.removeEventListener("focusin", forward);
      }),
  ).pipe(Effect.as(Component.noop)),
);
