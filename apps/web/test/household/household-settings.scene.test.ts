import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { HouseholdSettingsNoDeps } from "../../src/household/household-settings.ts";
import { ada } from "./household-settings.cases.ts";

it.effect("shows members and opens the selected member’s editor", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(HouseholdSettingsNoDeps, {});

    scene
      .loaded("members", [ada])
      .click(Locator.attr("aria-label", "Edit Ada"))
      .expect(Locator.tag("h3"))
      .toHaveText("Edit Ada");
  }),
);
