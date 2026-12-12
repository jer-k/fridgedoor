import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { IconButtonExample, iconButtonExamples } from "./icon-button.cases.ts";

const add = HtmlLocator.role("button", { name: "Add event" });

const pin = HtmlLocator.role("button", { name: "Pin event" });

const status = HtmlLocator.role("status");

it.effect("names a plain button and sends the consumer's press message", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(IconButtonExample, iconButtonExamples.action.props);

    scene
      .expect(add)
      .toHaveAttributes({ type: "button", "aria-pressed": false, "data-pressed": false })
      .expect(Locator.tag("span"))
      .toHaveAttributes({ "aria-hidden": "true" })
      .expect(Locator.tag("svg"))
      .toExist()
      .click(add)
      .expect(status)
      .toHaveText("Activations: 1");
  }),
);

it.effect("renders and reports the next toggle state with a stable name", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(IconButtonExample, iconButtonExamples.toggle.props);

    scene
      .expect(pin)
      .toHaveAttributes({ type: "button", "aria-pressed": "false", "data-pressed": false })
      .click(pin)
      .expect(pin)
      .toHaveAttributes({ "aria-pressed": "true", "data-pressed": "" })
      .expect(status)
      .toHaveText("Pin requested")
      .click(pin)
      .expect(pin)
      .toHaveAttributes({ "aria-pressed": "false", "data-pressed": false })
      .expect(status)
      .toHaveText("Unpin requested");
  }),
);

it.effect("keeps the supplied value when the parent has yet to accept a toggle request", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(IconButtonExample, iconButtonExamples.controlled.props);

    scene
      .click(pin)
      .expect(status)
      .toHaveText("Unpin requested")
      .expect(pin)
      .toHaveAttributes({ "aria-pressed": "true", "data-pressed": "" });
  }),
);

it.effect("keeps the pressed state when a toggle is natively disabled", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(IconButtonExample, iconButtonExamples.disabled.props);

    scene
      .expect(pin)
      .toBeDisabled()
      .expect(pin)
      .toHaveAttributes({ "aria-pressed": "true", "data-pressed": "" });
  }),
);
