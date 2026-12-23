import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import {
  HouseholdSettingsMessage as Message,
  HouseholdSettingsNoDeps,
  SaveMember,
} from "../../src/household/household-settings.ts";
import { ada } from "./household-settings.cases.ts";

it.effect("shows members and opens the selected member’s editor", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(HouseholdSettingsNoDeps, { live: false });

    scene
      .loaded("members", [ada])
      .click(Locator.attr("aria-label", "Edit Ada"))
      .expect(Locator.tag("h3"))
      .toHaveText("Edit Ada");
  }),
);

it.effect("shows the members its page already has until its own read answers", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(HouseholdSettingsNoDeps, { live: false, members: [ada] });

    scene.expect(Locator.text("Loading members…")).toBeAbsent();
    scene.expect(Locator.attr("aria-label", "Edit Ada")).toExist();

    scene.loaded("members", [{ ...ada, name: "Adeline", version: "2" }]);
    scene.expect(Locator.attr("aria-label", "Edit Ada")).toBeAbsent();
    scene.expect(Locator.attr("aria-label", "Edit Adeline")).toExist();
  }),
);

it.effect("closes a stale editor and leaves the conflict visible beside the refreshed list", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(HouseholdSettingsNoDeps, { live: true });

    scene
      .loaded("members", [ada])
      .click(Locator.attr("aria-label", "Edit Ada"))
      .click(HtmlLocator.role("button", { name: "Save member" }))
      .resolve(SaveMember, Message.FoundChangedMember())
      .loaded("members", [{ ...ada, name: "Adeline", version: "2" }]);

    scene
      .expect(Locator.attr("role", "alert"))
      .toHaveText("This member changed on another device. Reopen their details to try again.");
    scene.expect(Locator.attr("aria-label", "Edit Adeline")).toExist();
  }),
);
