import { HtmlPlay } from "@effect/ui/html/testing";
import { Locator, TestHost } from "@effect/ui/testing";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { AppCases } from "./app.cases.ts";

it.layer(TestHost.layer())("App cases", (it) => {
  it.effect("renders the health result from the workbench case", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(AppCases["connected-pg"]);
      yield* play.expect(Locator.tag("p")).toHaveText("Connected · pg");
    }),
  );
});
