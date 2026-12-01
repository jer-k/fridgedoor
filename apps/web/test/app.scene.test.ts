import { HtmlScene } from "@effect/ui/html/testing";
import { Locator } from "@effect/ui/testing";
import { describe, it } from "@effect/vitest";
import { DatabaseUnavailable, Health } from "@fridgedoor/domain/health";
import { Effect } from "effect";
import { AppNoDeps } from "../src/app.ts";

const status = Locator.tag("p");

describe("App", () => {
  it.effect("shows which database the server is using", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(AppNoDeps, {});
      s.loaded("health", new Health({ status: "ok", database: "sqlite" }))
        .expect(status)
        .toHaveText("Connected · sqlite");
    }),
  );

  it.effect("says when the server is unavailable", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(AppNoDeps, {});
      s.loadFailed("health", new DatabaseUnavailable())
        .expect(status)
        .toHaveText("Server unavailable");
    }),
  );
});
