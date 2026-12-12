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
      .toHaveAttributes({ type: "button", "aria-pressed": false })
      .expect(Locator.tag("span"))
      .toHaveAttributes({ "aria-hidden": "true" })
      .expect(Locator.tag("svg"))
      .toExist()
      .click(add)
      .expect(status)
      .toHaveText("Activations: 1");
  }),
);

it.effect("reflects the parent's pressed state while keeping the same name", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(IconButtonExample, iconButtonExamples.toggle.props);

    scene
      .expect(pin)
      .toHaveAttributes({ "aria-pressed": "false" })
      .click(pin)
      .expect(pin)
      .toHaveAttributes({ "aria-pressed": "true" })
      .click(pin)
      .expect(pin)
      .toHaveAttributes({ "aria-pressed": "false" });
  }),
);

it.effect("puts an unavailable button in the native disabled state", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(IconButtonExample, iconButtonExamples.disabled.props);

    scene.expect(pin).toBeDisabled().expect(pin).toHaveAttributes({ "aria-pressed": "false" });
  }),
);
