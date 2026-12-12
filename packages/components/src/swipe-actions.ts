import { Schema } from "effect";
import { Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { DirectionProvider } from "effect/ui/kit";
import {
  SwipeActionsProps,
  TrackSwipeActions,
  swipeActionsContentReserve,
} from "./track-swipe-actions.ts";

export { SwipeActionsProps } from "./track-swipe-actions.ts";

/** Requests a change to the open prop after a swipe, toggle activation, or Escape. */
export const SwipeActionsEvents = UiSchema.TaggedEnum({
  RequestedOpenChange: {
    open: Schema.Boolean,
    reason: Schema.Literals(["swipe", "toggle", "escape"]),
  },
});

/** An event emitted by a SwipeActions row. */
export type SwipeActionsEvents = typeof SwipeActionsEvents.Type;

const SwipeActionsMessage = UiSchema.TaggedEnum({
  ActivatedToggle: {},
  PressedEscape: {},
  ReleasedSwipe: { open: Schema.Boolean },
});

/**
 * Headless swipe-to-reveal actions at the logical inline end of a row.
 * Render the toggle and viewport directly in the root, and the content and
 * actions directly in the viewport. Keep the actions mounted to retain state.
 */
export const SwipeActionsNoDeps = Html.component({
  name: "SwipeActions",
  props: SwipeActionsProps,
  model: Schema.Struct({}),
  message: SwipeActionsMessage,
  events: SwipeActionsEvents,
  reads: { direction: { owner: DirectionProvider, optional: true } },
  restore: false,
}).make({
  init: () => ({}),
  update: {
    ActivatedToggle: ($) =>
      $.emit(SwipeActionsEvents.RequestedOpenChange({ open: !$.props.open, reason: "toggle" })),
    PressedEscape: ($) =>
      $.props.open
        ? $.emit(SwipeActionsEvents.RequestedOpenChange({ open: false, reason: "escape" }))
        : $.model,
    ReleasedSwipe: ($, { open }) =>
      open !== $.props.open
        ? $.emit(SwipeActionsEvents.RequestedOpenChange({ open, reason: "swipe" }))
        : $.model,
  },
  parts: (p) => {
    const { open, revealWidth, mouse } = p.props;

    const direction = p.props.direction ?? p.reads.direction?.direction;
    const actionsId = p.id("actions");

    return {
      root: p.part(["div", "article", "li", "section"], (b) =>
        b
          .attrs({
            "data-swipe-actions-root": "",
            "data-part": "root",
            "data-open": open ? "" : undefined,
            dir: direction,
          })
          .on(
            "keydown",
            ({ key, alt, ctrl, meta, shift, editable }) =>
              open && key === "Escape" && !alt && !ctrl && !meta && !shift && !editable
                ? SwipeActionsMessage.PressedEscape()
                : undefined,
            { preventDefault: true },
          ),
      ),
      toggle: p.part("button", (b) =>
        b
          .attrs({
            "data-part": "toggle",
            "data-swipe-ignore": "",
            type: "button",
            "aria-controls": actionsId,
            "aria-expanded": open ? "true" : "false",
          })
          .on("click", SwipeActionsMessage.ActivatedToggle()),
      ),
      viewport: p.part(["div", "section"], (b) =>
        b
          .attrs({ "data-part": "viewport", "data-swipe-actions-viewport": "" })
          .style({
            "--swipe-actions-content-reserve": `${swipeActionsContentReserve}px`,
            "--swipe-actions-rest": open ? `${revealWidth}px` : "0px",
          })
          .onMount(
            TrackSwipeActions({ open, revealWidth, direction, mouse }).pipe(
              Mount.map((open) => SwipeActionsMessage.ReleasedSwipe({ open })),
            ),
          ),
      ),
      content: p.part((b) => b.attr("data-part", "content")),
      actions: p.part(["div", "section"], (b) =>
        b
          .attrs({
            id: actionsId,
            "data-part": "actions",
            inert: open ? undefined : "",
          })
          .style({ display: open ? undefined : "var(--swipe-actions-closed-display, none)" }),
      ),
    };
  },
});

/** SwipeActions with no application Layers required. */
export const SwipeActions = SwipeActionsNoDeps;
