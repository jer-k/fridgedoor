import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { TabsCases } from "./tabs.cases.ts";

const tab = (name: string) => HtmlLocator.role("tab", { name });

const selected = { "aria-selected": "true" };

describe("Tabs with the real kit", () => {
  it.effect("ignores a disabled tab", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(TabsCases.disabled);

      yield* play.click(tab("Streaks"));
      yield* play.expect(tab("Board")).toHaveAttributes(selected);
      yield* play.click(tab("My routine"));
      yield* play.expect(tab("My routine")).toHaveAttributes(selected);
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("keeps nested tabs apart", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(TabsCases.nested);

      yield* play.click(tab("Garden"));
      yield* play.expect(tab("Garden")).toHaveAttributes(selected);
      yield* play.expect(tab("Board")).toHaveAttributes(selected);
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
