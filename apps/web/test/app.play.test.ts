import { HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { AppCases } from "./app.cases.ts";

it.layer(TestHost.layer())("App cases", (it) => {
  it.effect("renders the fallback route", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(AppCases["page-not-found"]);
      yield* play.expect(Locator.tag("h1")).toHaveText("Page not found");
    }),
  );
});
