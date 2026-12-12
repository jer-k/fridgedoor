import { assert, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { SwipeActionsCases } from "./swipe-actions.cases.ts";

it.layer(TestHost.layer())("SwipeActions as a Play", (it) => {
  it.effect("the consumer can run an action and close the tray", () =>
    Effect.gen(function* () {
      assert.isDefined(SwipeActionsCases.closed);
      const play = yield* HtmlPlay.fromCase(SwipeActionsCases.closed);
      const toggle = HtmlLocator.role("button", { name: "Row actions" });

      yield* play.click(toggle);
      yield* play.click(HtmlLocator.role("button", { name: "Pin" }));
      yield* play.expect(HtmlLocator.role("status")).toHaveText("Pinned");
    }),
  );
});
