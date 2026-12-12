import { Effect } from "effect";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { it } from "@effect/vitest";
import { SwipeActionsEvents, SwipeActionsNoDeps } from "../src/swipe-actions.ts";
import { TrackSwipeActions } from "../src/track-swipe-actions.ts";

const toggle = HtmlLocator.role("button", { name: "Row actions" });

const actions = Locator.attr("data-part", "actions");

it.effect("keeps actions inert until the parent accepts the toggle request", () =>
  Effect.gen(function* () {
    const props = { open: false, revealWidth: 152 };

    const scene = yield* HtmlScene.make(SwipeActionsNoDeps, props, {
      elements: Html.vocabulary,
      view: (swipeActions, h) =>
        swipeActions
          .root(h.div)
          .children(
            swipeActions.toggle(h.button).children("Row actions"),
            swipeActions
              .viewport(h.div)
              .children(
                swipeActions.content(h.div).children("Water the herbs"),
                swipeActions.actions(h.div).children(h.button("Pin")),
              ),
          ),
    });

    scene.expectMount(TrackSwipeActions({ ...props, direction: undefined, mouse: undefined }));
    scene.expect(toggle).toHaveAttributes({
      type: "button",
      "aria-expanded": "false",
    });
    scene.expect(actions).toHaveAttribute("inert", "");
    scene
      .click(toggle)
      .emitted(SwipeActionsEvents.RequestedOpenChange({ open: true, reason: "toggle" }));
    scene.expect(toggle).toHaveAttribute("aria-expanded", "false");
    scene.expect(actions).toHaveAttribute("inert", "");

    scene
      .mounted(TrackSwipeActions, true)
      .emitted(SwipeActionsEvents.RequestedOpenChange({ open: true, reason: "swipe" }));
    scene.expect(toggle).toHaveAttribute("aria-expanded", "false");

    scene.props({ ...props, open: true });
    scene.expect(toggle).toHaveAttribute("aria-expanded", "true");
    scene.expect(actions).toHaveAttributes({ inert: false });

    scene
      .keydown(HtmlLocator.role("button", { name: "Pin" }), "Escape")
      .emitted(SwipeActionsEvents.RequestedOpenChange({ open: false, reason: "escape" }));
    scene.expectDefaultPrevented(true);
    scene.expect(toggle).toHaveAttribute("aria-expanded", "true");

    scene.props(props);
    scene.keydown(toggle, "Escape").expectDefaultPrevented(false).expectIgnored();
    scene.expect(actions).toHaveAttribute("inert", "");
  }),
);
