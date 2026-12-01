import { Html } from "@effect/ui/html";
import { HtmlPlay } from "@effect/ui/html/testing";
import { Locator, TestHost } from "@effect/ui/testing";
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

it.layer(TestHost.layer())("TimeGrid clock", (it) => {
  it.effect("starts a minute subscription only while the display contains today", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse("2026-11-02T07:59:30Z"));
      const props = { ...emptyGrid, view: "day" } satisfies TimeGridProps;
      const play = yield* HtmlPlay.make(TimeGridPlay, props);
      const line = Locator.attr("data-part", "now-line");
      const timer = "TickTimeGridClock";

      const lifecycle = () =>
        play.root
          .log()
          .flatMap((entry) =>
            (Predicate.isTagged(entry, "SubscriptionStarted") ||
              Predicate.isTagged(entry, "SubscriptionStopped")) &&
            entry.name === timer
              ? [entry._tag]
              : [],
          );

      const ticks = () =>
        play.root
          .log()
          .filter(
            (entry) =>
              Predicate.isTagged(entry, "Update") &&
              Predicate.isTagged(entry.source, "Subscription") &&
              entry.source.name === timer,
          ).length;

      yield* play.expect(line).toHaveCount(1);
      expect(lifecycle()).toEqual(["SubscriptionStarted"]);
      yield* TestClock.adjust("30 seconds");
      yield* play.expect(line).toHaveCount(0);
      expect(lifecycle()).toEqual(["SubscriptionStarted", "SubscriptionStopped"]);
      expect(ticks()).toBe(1);

      yield* TestClock.adjust("30 seconds");
      yield* play.expect(line).toHaveCount(0);
      expect(ticks()).toBe(1);

      play.root.setProps({ ...props, startDay: "2026-11-02" });
      yield* play.expect(line).toHaveAttribute("style", "--fd-calendar-minute:0.5");
      expect(lifecycle()).toEqual([
        "SubscriptionStarted",
        "SubscriptionStopped",
        "SubscriptionStarted",
      ]);

      yield* TestClock.adjust("29 seconds");
      yield* play.expect(line).toHaveAttribute("style", "--fd-calendar-minute:0.5");
      expect(ticks()).toBe(1);
      yield* TestClock.adjust("1 second");
      yield* play.expect(line).toHaveAttribute("style", "--fd-calendar-minute:1");
      expect(ticks()).toBe(2);
    }),
  );

  it.effect("repositions the marker at the minute boundary", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse("2026-11-01T18:14:59Z"));
      const play = yield* HtmlPlay.make(TimeGridPlay, { ...emptyGrid, view: "day" });
      const line = Locator.attr("data-part", "now-line");

      yield* play.expect(line).toHaveAttribute("style", "--fd-calendar-minute:614.9833333333333");
      yield* TestClock.adjust("1 second");
      yield* play.expect(line).toHaveAttribute("style", "--fd-calendar-minute:615");
    }),
  );
});
