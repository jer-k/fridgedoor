import { HtmlLocator, HtmlPlay } from "@effect/ui/html/testing";
import { Locator, TestHost } from "@effect/ui/testing";
import { assert, it } from "@effect/vitest";
import { Effect } from "effect";
import { LightboxCases } from "./lightbox.cases.ts";

it.layer(TestHost.layer())("Lightbox as a Play", (it) => {
  it.effect("opens at a thumbnail, pages with a native button and returns to the gallery", () =>
    Effect.gen(function* () {
      assert.isDefined(LightboxCases.gallery);
      const play = yield* HtmlPlay.fromCase(LightboxCases.gallery);
      const dialog = HtmlLocator.role("dialog", { name: "Family photos" });
      const next = HtmlLocator.role("button", { name: "Next photo" });

      yield* play.expect(dialog).toHaveCount(0);
      yield* play.click(HtmlLocator.role("button", { name: "Glacier" }));
      yield* play.expect(dialog).toExist();
      yield* play.expect(HtmlLocator.role("status")).toHaveText("");
      yield* play.expect(HtmlLocator.role("button", { name: "Zoom out" })).toBeDisabled();
      yield* play.click(next);
      yield* play.expect(next).toBeDisabled();
      yield* play.expect(HtmlLocator.role("status")).toHaveText("Photo 3 of 3");
      yield* play.click(HtmlLocator.role("button", { name: "Close viewer" }));
      yield* play.expect(Locator.text("Closed by button")).toExist();
    }),
  );
});
