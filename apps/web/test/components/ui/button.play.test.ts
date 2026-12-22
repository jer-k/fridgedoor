import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { ButtonCases } from "./button.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

describe("Button with a real Dialog", () => {
  it.effect("keeps the trigger's state through open and close", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ButtonCases.dialog);
      const trigger = button("Open settings");

      yield* play.expect(trigger).toHaveAttributes({
        "aria-haspopup": "dialog",
        "aria-expanded": "false",
        "data-popup-open": false,
      });
      yield* play.click(trigger);
      yield* play
        .expect(trigger)
        .toHaveAttributes({ "aria-expanded": "true", "data-popup-open": "" });
      yield* play.expect(trigger).toHaveAttribute("class", /rounded-control/);
      yield* play.click(button("Close"));
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "false");
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
