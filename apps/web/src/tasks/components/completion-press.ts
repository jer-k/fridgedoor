import { Effect } from "effect";
import { Mount } from "effect/ui";

/** Null records a press outside a completion control. Undefined is reserved for no observed press. */
function action(event: Event) {
  return event.target instanceof Element
    ? (event.target.closest("[data-completion-action]")?.getAttribute("data-completion-action") ??
        null)
    : null;
}

/**
 * A live refresh can reuse the pressed button for a different slot or revision.
 * Check the original action before the browser's click reaches Effect UI's
 * delegated capture listener, including the inline routine.
 * Leave scrolling, focus and activation of an unchanged control to the browser.
 */
export const GuardCompletionPress = Mount.make("GuardCompletionPress", {}, (root: HTMLElement) =>
  Effect.callback<never>((_, signal) => {
    const view = root.ownerDocument.defaultView;

    if (view === null) return;

    const options = { capture: true, signal };
    let pointer: string | null | undefined;
    let space: string | null | undefined;

    view.addEventListener(
      "pointerdown",
      (event) => {
        if (event.isPrimary) pointer = action(event);
      },
      options,
    );
    view.addEventListener(
      "pointercancel",
      (event) => {
        if (event.isPrimary) pointer = undefined;
      },
      options,
    );
    view.addEventListener(
      "click",
      (event) => {
        if (event.detail === 0) return;
        const pressed = pointer;
        pointer = undefined;

        if (pressed !== undefined && pressed !== action(event)) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      },
      options,
    );
    view.addEventListener(
      "keydown",
      (event) => {
        if (event.key === " " && !event.repeat) space = action(event);
      },
      options,
    );
    view.addEventListener(
      "keyup",
      (event) => {
        if (event.key !== " ") return;

        if (space != null && space !== action(event)) event.preventDefault();
        space = undefined;
      },
      options,
    );
  }),
);
