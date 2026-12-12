import { Html } from "effect/ui/html";
import { HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { expect, it } from "@effect/vitest";
import { Effect, Predicate, Schema } from "effect";
import { TestClock } from "effect/testing";
import { TimeGridMarkup, emptyGrid } from "./time-grid.cases.ts";
import { TimeGrid, TimeGridProps } from "../../src/ui/time-grid.ts";

const TimeGridPlay = Html.component({
  name: "TimeGridPlay",
  props: TimeGridProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => TimeGrid(h, { props: h.props, view: (timeGrid) => TimeGridMarkup(h, timeGrid) }),
});

const line = Locator.attr("data-part", "now-line");

const samples = <Model, Message, Events, Props>(
  play: HtmlPlay.HtmlPlay<Model, Message, Events, Props>,
) =>
  play.root
    .log()
    .filter(
      (entry) =>
        Predicate.isTagged(entry, "Update") &&
        Predicate.isTagged(entry.source, "Subscription") &&
        entry.source.name === "TimeGridClock",
    ).length;

it.layer(TestHost.layer())("TimeGrid clock", (it) => {
  it.effect("stops sampling when the display is in the past and reschedules on prop changes", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse("2026-11-02T07:59:30Z"));
      const props = { ...emptyGrid, view: "day" } satisfies TimeGridProps;
      const play = yield* HtmlPlay.make(TimeGridPlay, props);

      yield* play.expect(line).toHaveCount(1);
      yield* TestClock.adjust("30 seconds");
      yield* play.expect(line).toHaveCount(0);
      expect(samples(play)).toBe(2);

      yield* TestClock.adjust("30 seconds");
      yield* play.expect(line).toHaveCount(0);
      expect(samples(play)).toBe(2);

      play.root.setProps({ ...props, startDay: "2026-11-02" });
      yield* play.expect(line).toHaveAttribute("style", "--fd-calendar-minute:0.5");
      expect(samples(play)).toBe(3);

      yield* TestClock.adjust("29 seconds");
      yield* play.expect(line).toHaveAttribute("style", "--fd-calendar-minute:0.5");
      expect(samples(play)).toBe(3);
      yield* TestClock.adjust("1 second");
      yield* play.expect(line).toHaveAttribute("style", "--fd-calendar-minute:1");
      expect(samples(play)).toBe(4);
    }),
  );

  it.effect(
    "waits for a distant future date and starts showing current time at local midnight",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-10-01T07:00:00Z"));
        const play = yield* HtmlPlay.make(TimeGridPlay, { ...emptyGrid, view: "day" });

        yield* play.expect(line).toHaveCount(0);
        yield* TestClock.adjust("1 hour");
        yield* TestHost.settle;
        expect(samples(play)).toBe(1);

        yield* TestClock.setTime(Date.parse("2026-11-01T06:59:59Z"));
        yield* play.expect(line).toHaveCount(0);
        expect(samples(play)).toBe(2);

        yield* TestClock.adjust("1 second");
        yield* play.expect(line).toHaveAttribute("style", "--fd-calendar-minute:0");
        yield* TestClock.adjust("1 minute");
        yield* play.expect(line).toHaveAttribute("style", "--fd-calendar-minute:1");
      }),
  );

  it.effect("cancels an old range's wake and refreshes the visible range on resume", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse("2026-11-01T06:59:59Z"));
      const props = { ...emptyGrid, view: "day" } satisfies TimeGridProps;
      const play = yield* HtmlPlay.make(TimeGridPlay, props);

      yield* play.expect(line).toHaveCount(0);
      play.root.setProps({ ...props, startDay: "2026-11-02" });
      yield* TestHost.settle;
      yield* TestClock.adjust("1 second");
      yield* play.expect(line).toHaveCount(0);
      expect(samples(play)).toBe(2);

      yield* TestHost.setVisible(false);
      yield* TestClock.setTime(Date.parse("2026-11-02T08:15:00Z"));
      yield* play.expect(line).toHaveCount(0);
      expect(samples(play)).toBe(2);

      yield* TestHost.setVisible(true);
      yield* play.expect(line).toHaveAttribute("style", "--fd-calendar-minute:15");
      expect(samples(play)).toBe(3);
    }),
  );

  it.effect("repositions the marker at the minute boundary", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse("2026-11-01T18:14:59Z"));
      const play = yield* HtmlPlay.make(TimeGridPlay, { ...emptyGrid, view: "day" });

      yield* play.expect(line).toHaveAttribute("style", "--fd-calendar-minute:614.9833333333333");
      yield* TestClock.adjust("1 second");
      yield* play.expect(line).toHaveAttribute("style", "--fd-calendar-minute:615");
    }),
  );
});
