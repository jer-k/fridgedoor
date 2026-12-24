import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { IcsFeedSetupNoDeps } from "../../src/calendar/ics-feed-setup.ts";
import { IcsFeedAliasesReadFailed } from "../../src/queries/list-ics-feed-aliases.ts";

const school = { id: "a8a8ebc0-9c9f-46c4-8ca4-c2a3c834023a", label: "School timetable" };

const button = (name: string) => HtmlLocator.role("button", { name });

const open = button("Add ICS subscription");

it.effect("offers setup only after a nonempty catalog loads", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(IcsFeedSetupNoDeps, {
      defaultTimeZone: "America/Los_Angeles",
    });

    scene.loaded("members", []);
    scene.expect(open).toBeAbsent();
    scene.loadFailed("aliases", new IcsFeedAliasesReadFailed()).expect(open).toBeAbsent();
    scene.loaded("aliases", []).expect(open).toBeAbsent();
    scene.loaded("aliases", [school]).expect(open).toExist();
  }),
);
