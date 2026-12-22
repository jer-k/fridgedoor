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
      .loaded("access", { mode: "disabled" })
      .loaded("health", new Health({ status: "ok", database: "sqlite" }))
      .expect(Locator.text("Connected · sqlite"))
      .toExist();
  }),
);

it.effect("says when the server is unavailable", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(SettingsPageNoDeps, props);
    scene
      .loadFailed("access", "unavailable")
      .loadFailed("health", new DatabaseUnavailable())
      .expect(Locator.text("Server unavailable"))
      .toExist();
  }),
);

it.effect(
  "links protected installations to administration with the same wall and board preferences",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(SettingsPageNoDeps, {
        ...props,
        wall: true,
        boardView: "family",
      });

      scene.loaded("access", { mode: "protected" }).keepPending("health");
      scene
        .expect(Locator.text("Household administration"))
        .toHaveAttributes({ href: "/admin?view=family&density=wall" });
      scene.expect(Locator.text("Sign in to edit")).toExist();
    }),
);
