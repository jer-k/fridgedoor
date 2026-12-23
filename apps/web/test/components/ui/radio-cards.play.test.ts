import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { RadioCardsCases } from "./radio-cards.cases.ts";

const radio = (name: string) => HtmlLocator.role("radio", { name });

const status = HtmlLocator.role("status");

describe("RadioCards picks", () => {
  it.effect("sends one message for a pick and none for the picked one", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(RadioCardsCases.three);

      yield* play.click(radio("Anyone"));
      yield* play.expect(status).toHaveText("Chosen: anyone. Picks: 0");
      yield* play.click(radio("Everyone"));
      yield* play.expect(status).toHaveText("Chosen: everyone. Picks: 1");
      yield* play.expect(radio("Everyone")).toHaveAttribute("aria-checked", "true");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("moves and picks with the arrow keys, wrapping at the ends", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(RadioCardsCases.three);

      yield* play.keydown(radio("Anyone"), "ArrowDown");
      yield* play.expect(status).toHaveText("Chosen: everyone. Picks: 1");
      yield* play.keydown(radio("Everyone"), "ArrowLeft");
      yield* play.keydown(radio("Anyone"), "ArrowUp");
      yield* play.expect(status).toHaveText("Chosen: turns. Picks: 3");
      yield* play
        .expect(radio("Take turns"))
        .toHaveAttributes({ "aria-checked": "true", tabindex: "0" });
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("sends nothing for a disabled choice and skips it", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(RadioCardsCases.oneDisabled);

      yield* play.expect(radio("Take turns")).toBeDisabled();
      yield* play.expect(status).toHaveText("Chosen: anyone. Picks: 0");
      yield* play.keydown(radio("Anyone"), "ArrowUp");
      yield* play.expect(status).toHaveText("Chosen: everyone. Picks: 1");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("stays where it was when the pick is refused", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(RadioCardsCases.refused);

      yield* play.click(radio("Take turns"));
      yield* play.expect(status).toHaveText("Chosen: anyone. Picks: 1");
      yield* play.expect(radio("Anyone")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(radio("Take turns")).toHaveAttribute("aria-checked", "false");
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
