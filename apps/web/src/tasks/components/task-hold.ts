import { Effect } from "effect";
import { Component, Mount } from "effect/ui";

/** A finger held on a draggable title picks the task up, so the browser's own menu stays away. */
export const HoldTaskTitle = Mount.make("HoldTaskTitle", {}, (board: HTMLElement) =>
  Effect.gen(function* () {
    const listeners = new AbortController();
    const options = { capture: true, signal: listeners.signal };
    let touch = false;

    yield* Effect.acquireRelease(
      Effect.sync(() => {
        board.addEventListener(
          "pointerdown",
          (event) => {
            touch = event.pointerType === "touch";
          },
          options,
        );
        board.addEventListener(
          "contextmenu",
          (event) => {
            if (
              touch &&
              event.target instanceof Element &&
              event.target.closest("[data-task-handle]") !== null
            ) {
              event.preventDefault();
            }
          },
          options,
        );
      }),
      () => Effect.sync(() => listeners.abort()),
    );

    return Component.noop;
  }),
);
