import { HtmlLocator, HtmlPlay } from "@effect/ui/html/testing";
import { TestHost } from "@effect/ui/testing";
import { assert, it } from "@effect/vitest";
import { Effect } from "effect";
import { PagerCases } from "./pager.cases.ts";

it.layer(TestHost.layer())("Pager as a Play", (it) => {
  it.effect("requests both directions and renders the index accepted by the consumer", () =>
    Effect.gen(function* () {
      const bounded = PagerCases.bounded;
      assert.isDefined(bounded);
      const play = yield* HtmlPlay.fromCase(bounded);
      const previous = HtmlLocator.role("button", { name: "Previous day" });
      yield* play.expect(previous).toBeDisabled();

      yield* play.click(HtmlLocator.role("button", { name: "Next day" }));
      yield* play
        .expect(HtmlLocator.role("heading", { name: "Tuesday, November 3, 2026" }))
        .toExist();
      yield* play.expect(previous).toBeDisabled(false);

      yield* play.click(previous);
      yield* play
        .expect(HtmlLocator.role("heading", { name: "Monday, November 2, 2026" }))
        .toExist();
      yield* play.expect(previous).toBeDisabled();
    }),
  );
});
