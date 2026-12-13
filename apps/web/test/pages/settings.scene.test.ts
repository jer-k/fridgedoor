import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { it } from "@effect/vitest";
import { Health } from "@fridgedoor/domain/health";
import { DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Effect } from "effect";
import { SettingsPageNoDeps } from "../../src/pages/settings.ts";

const status = Locator.attr("role", "status");

it.effect("shows which database the server is using", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(SettingsPageNoDeps, {});
    scene
      .loaded("health", new Health({ status: "ok", database: "sqlite" }))
      .expect(status)
      .toHaveText("Connected · sqlite");
  }),
);

it.effect("says when the server is unavailable", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(SettingsPageNoDeps, {});
    scene
      .loadFailed("health", new DatabaseUnavailable())
      .expect(status)
      .toHaveText("Server unavailable");
  }),
);
