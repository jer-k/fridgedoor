import { HtmlLocator, HtmlPlay } from "@effect/ui/html/testing";
import { TestHost } from "@effect/ui/testing";
import { assert, it } from "@effect/vitest";
import { Effect } from "effect";
import { CarouselCases } from "./carousel.cases.ts";

it.layer(TestHost.layer())("Carousel as a Play", (it) => {
  it.effect("selects an accepted tab and navigates back through the native controls", () =>
    Effect.gen(function* () {
      assert.isDefined(CarouselCases.photo);
      const play = yield* HtmlPlay.fromCase(CarouselCases.photo);
      const previous = HtmlLocator.role("button", { name: "Previous photo" });
      yield* play.expect(previous).toBeDisabled();

      yield* play.click(HtmlLocator.role("tab", { name: "Pines" }));
      yield* play.expect(HtmlLocator.role("status")).toHaveText("Pines");

      yield* play.click(previous);
      yield* play.expect(HtmlLocator.role("status")).toHaveText("Glacier");
    }),
  );
});
