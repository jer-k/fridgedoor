import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { it } from "@effect/vitest";
import { Health } from "@fridgedoor/domain/health";
import { DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Effect } from "effect";
import { SettingsPageNoDeps } from "../../src/pages/settings.ts";

const props = {
  timeZone: "UTC",
  householdTimeZone: {
    saved: { timeZone: null, version: 0 },
    deviceTimeZone: "UTC",
    waiting: false,
    failed: false,
  },
};

it.effect("shows which database the server is using", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(SettingsPageNoDeps, props);
    scene
      .loaded("health", new Health({ status: "ok", database: "sqlite" }))
      .expect(Locator.text("Connected · sqlite"))
      .toExist();
  }),
);

it.effect("says when the server is unavailable", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(SettingsPageNoDeps, props);
    scene
      .loadFailed("health", new DatabaseUnavailable())
      .expect(Locator.text("Server unavailable"))
      .toExist();
  }),
);
