import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { ReadOutageExample } from "./read-outage-notice.cases.ts";

it.effect("announces one dated notice and leaves the content visible after retry", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReadOutageExample, {
      density: "wall",
      report: {
        timestamp: Date.parse("2026-12-21T01:42:00Z"),
        unreachable: false,
        writesBlocked: true,
      },
    });

    const status = HtmlLocator.role("status");
    const dinner = Locator.text("Vegetable soup", { exact: true });

    scene.expect(dinner).toExist();
    scene.expect(status).toHaveCount(1);
    scene
      .expect(status)
      .toHaveText(
        "Couldn’t refresh. Last updated Dec 20, 2026, 5:42 PM. Some actions need a fresh update.",
      );
    scene.click(HtmlLocator.role("button", { name: "Try again to refresh this page" }));
    scene.expect(status).toHaveText("");
    scene.expect(dinner).toExist();
  }),
);
