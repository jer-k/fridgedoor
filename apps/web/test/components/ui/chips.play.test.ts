import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { ChipsCases, ChipsShowcase } from "./chips.cases.ts";

const radio = (name: string) => HtmlLocator.role("radio", { name });

const box = (name: string) => HtmlLocator.role("checkbox", { name });

const status = HtmlLocator.role("status");

describe("Chips picks", () => {
  it.effect("sends one message for a pick and none for the picked chip", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ChipsCases.parts);

      yield* play.click(radio("Morning"));
      yield* play.expect(status).toHaveText("Picked: Morning. Picks: 0");
      yield* play.click(radio("Evening"));
      yield* play.expect(status).toHaveText("Picked: Evening. Picks: 1");
      yield* play.expect(radio("Evening")).toHaveAttribute("aria-checked", "true");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("picks with the arrow keys, wrapping at the ends", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ChipsCases.parts);

      yield* play.keydown(radio("Morning"), "ArrowLeft");
      yield* play.expect(status).toHaveText("Picked: Evening. Picks: 1");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("keeps the order of the options however they are picked", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ChipsCases.nothing);

      yield* play.click(box("Friday"));
      yield* play.click(box("Monday"));
      yield* play.expect(status).toHaveText("Picked: Mon, Fri. Picks: 2");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("lets the last chip be turned off", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ChipsCases.names);

      yield* play.click(box("J"));
      yield* play.expect(status).toHaveText("Picked: nothing. Picks: 1");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("sends nothing from a disabled chip", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ChipsCases.oneDisabled);

      yield* play.keydown(radio("Kit"), "ArrowRight");
      yield* play.expect(status).toHaveText("Picked: Grandma Jo. Picks: 1");
      yield* play.expect(radio("Sam")).toBeDisabled();
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("stays where it was when a pick is refused", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ChipsCases.refused);

      yield* play.click(box("Friday"));
      yield* play.expect(status).toHaveText("Picked: Mon. Picks: 1");
      yield* play.expect(box("Friday")).toHaveAttribute("aria-checked", "false");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("filters the list under it", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ChipsCases.filter);

      yield* play.click(radio("Sam"));
      yield* play.expect(HtmlLocator.role("listitem")).toHaveCount(1);
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("draws every showcase", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ChipsShowcase, {});

      yield* play.expect(HtmlLocator.role("radiogroup")).toHaveCount(7);
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
