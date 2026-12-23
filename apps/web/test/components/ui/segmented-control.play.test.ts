import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { SegmentedControlCases } from "./segmented-control.cases.ts";

const radio = (name: string) => HtmlLocator.role("radio", { name });

const status = HtmlLocator.role("status");

describe("SegmentedControl picks", () => {
  it.effect("selects by press and by arrow key, wrapping at the ends", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(SegmentedControlCases.three);

      yield* play.click(radio("Day"));
      yield* play.expect(status).toHaveText("Showing day. Picks: 1");
      yield* play.keydown(radio("Day"), "ArrowRight");
      yield* play.expect(status).toHaveText("Showing week. Picks: 2");
      yield* play.expect(radio("Week")).toHaveAttributes({ "aria-checked": "true", tabindex: "0" });
      yield* play.keydown(radio("Week"), "ArrowLeft");
      yield* play.keydown(radio("Day"), "ArrowLeft");
      yield* play.expect(status).toHaveText("Showing month. Picks: 4");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("skips a disabled option", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(SegmentedControlCases.disabled);

      yield* play.keydown(radio("Week"), "ArrowRight");
      yield* play.expect(status).toHaveText("Showing day. Picks: 1");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("keeps the caller's value when a pick is refused", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(SegmentedControlCases.refused);

      yield* play.click(radio("Month"));
      yield* play.expect(status).toHaveText("Showing week. Picks: 1");
      yield* play.expect(radio("Week")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(radio("Month")).toHaveAttribute("aria-checked", "false");
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
