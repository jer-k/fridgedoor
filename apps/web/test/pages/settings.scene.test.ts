import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator, Scene } from "effect/ui/testing";
import { expect, it } from "@effect/vitest";
import { Health } from "@fridgedoor/domain/health";
import { DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Effect } from "effect";
import { PairingSettings } from "../../src/display/pairing-settings.ts";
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
      .keepPending("members")
      .keepPending("weather")
      .keepPending("calendars")
      .keepPending("feeds")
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
      .keepPending("members")
      .keepPending("weather")
      .keepPending("calendars")
      .keepPending("feeds")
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

      scene.loaded("access", { mode: "protected" }).keepPending("health").keepPending("members");
      scene.keepPending("weather").keepPending("calendars").keepPending("feeds");
      scene
        .expect(HtmlLocator.role("link", { name: "Open household administration" }))
        .toHaveAttributes({ href: "/admin?view=family&density=wall" });
      scene.expect(Locator.text("Sign in to edit")).toExist();
    }),
);

it.effect("mounts display pairing only when administration is protected or in demo mode", () =>
  Effect.gen(function* () {
    const displayId = "60fceb7f-feba-47b6-9c3e-d90040d62bb4";
    const scene = yield* HtmlScene.make(SettingsPageNoDeps, { ...props, displayId });
    scene.keepPending("health").keepPending("access").keepPending("members");
    scene
      .keepPending("reminders")
      .keepPending("weather")
      .keepPending("calendars")
      .keepPending("feeds");
    expect(Scene.children(scene.view, PairingSettings)).toHaveLength(0);

    for (const mode of ["protected", "demo", "disabled", "misconfigured"] as const) {
      scene.loaded("access", { mode });
      scene.loadFailed("access", "unavailable");
      expect(Scene.children(scene.view, PairingSettings)).toHaveLength(
        mode === "protected" || mode === "demo" ? 1 : 0,
      );
    }
  }),
);
