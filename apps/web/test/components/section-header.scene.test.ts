import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { SectionHeaderExample, sectionHeaderFixtures } from "./section-header.cases.ts";

it.effect("renders a native heading with the level and ID supplied by its section", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(SectionHeaderExample, sectionHeaderFixtures.titleOnly);

    scene
      .expect(HtmlLocator.role("region", { name: "Morning" }))
      .toHaveAttributes({ "aria-labelledby": "chore-section-title" })
      .expect(Locator.tag("h3"))
      .toHaveText("Morning")
      .expect(Locator.tag("p"))
      .toBeAbsent()
      .expect(HtmlLocator.role("button"))
      .toBeAbsent();
  }),
);

it.effect("keeps a zero count out of the heading name and dispatches the caller's action", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(SectionHeaderExample, sectionHeaderFixtures.chores);
    const action = HtmlLocator.role("button", { name: "Completed chores" });

    scene
      .expect(Locator.tag("h2"))
      .toHaveAccessibleName("Chores")
      .expect(Locator.tag("p"))
      .toHaveText("0 chores remaining")
      .expect(action)
      .toHaveAttributes({ "aria-expanded": "false", "aria-controls": "completed-chores" })
      .click(action)
      .expect(action)
      .toHaveAttributes({ "aria-expanded": "true" })
      .expect(HtmlLocator.role("listitem"))
      .toHaveText("Water the herbs");
  }),
);

it.effect("keeps the page heading ID, count and disclosure together at level one", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(SectionHeaderExample, {
      ...sectionHeaderFixtures.chores,
      level: 1,
    });

    scene
      .expect(HtmlLocator.role("heading", { name: "Chores", level: 1 }))
      .toHaveAttributes({ id: "chore-section-title" })
      .expect(Locator.tag("p"))
      .toHaveText("0 chores remaining")
      .click(HtmlLocator.role("button", { name: "Completed chores" }))
      .expect(HtmlLocator.role("listitem"))
      .toHaveText("Water the herbs");
  }),
);
