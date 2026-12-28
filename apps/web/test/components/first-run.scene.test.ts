import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { FirstRunNoDeps } from "../../src/components/first-run.ts";

it.effect("links empty households directly to member setup", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(FirstRunNoDeps, { settingsHref: "/settings?density=wall" });

    scene.expect(Locator.tag("h2")).toHaveText("Who lives here?");
    scene.expect(Locator.tag("a")).toHaveAttributes({
      href: "/settings?density=wall",
      "aria-label": "Add household members",
    });
  }),
);
