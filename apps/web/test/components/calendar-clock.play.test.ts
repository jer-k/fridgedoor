import { expect, it } from "@effect/vitest";
import { UtcDateTime } from "@fridgedoor/calendar/model";
import { Clock, Effect, Schema } from "effect";
import { TestClock } from "effect/testing";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import {
  calendarClockMessageFields,
  calendarClockSubscriptions,
} from "../../src/components/calendar-clock.ts";

const CalendarClockTest = Html.component({
  name: "CalendarClockTest",
  model: Schema.Struct({ visible: Schema.Boolean, now: Schema.NullOr(UtcDateTime) }),
  message: UiSchema.TaggedEnum(calendarClockMessageFields),
  restore: false,
}).make({
  init: () => ({ visible: false, now: null }),
  update: {
    ChangedVisibility: ($, { visible }) => $.evolve({ visible }),
    SampledCalendarClock: ($, { now }) => $.evolve({ now }),
  },
  subscriptions: ({ model }) => calendarClockSubscriptions(model.visible),
  view: (h, { now }) => h.time.attr("data-sample", "").children(now ?? "Waiting"),
});

const sample = Locator.attr("data-sample");

const pending = TestClock.testClockWith((clock) =>
  Effect.sync(() => clock.stateUnsafe().sleeps.map(([deadline]) => deadline)),
);

const midnight = Date.parse("2026-12-02T08:00:00Z");

it.layer(TestHost.layer())("Calendar clock", (it) => {
  it.effect("samples immediately to the second and then on aligned minutes", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(midnight - 15_250);
      const play = yield* HtmlPlay.make(CalendarClockTest, {});

      yield* play.expect(sample).toHaveText("2026-12-02T07:59:44Z");
      expect(yield* pending).toEqual([midnight]);
      yield* TestClock.adjust(15_249);
      yield* play.expect(sample).toHaveText("2026-12-02T07:59:44Z");
      yield* TestClock.adjust(1);
      yield* play.expect(sample).toHaveText("2026-12-02T08:00:00Z");
      expect(yield* pending).toEqual([midnight + 60_000]);
    }),
  );

  it.effect("stops while hidden or unmounted and samples the real time immediately on return", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(midnight - 250);
      yield* TestHost.setVisible(false);

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(CalendarClockTest, {});
        yield* play.expect(sample).toHaveText("Waiting");
        expect(yield* pending).toEqual([]);

        yield* TestHost.setVisible(true);
        yield* play.expect(sample).toHaveText("2026-12-02T07:59:59Z");
        expect(yield* pending).toEqual([midnight]);
        yield* TestHost.setVisible(false);
        yield* play.expect(sample).toHaveText("2026-12-02T07:59:59Z");
        expect(yield* pending).toEqual([]);

        yield* TestClock.adjust(185_900);
        yield* TestHost.setVisible(true);
        yield* play.expect(sample).toHaveText("2026-12-02T08:03:05Z");
        expect(yield* pending).toEqual([midnight + 240_000]);
      }).pipe(Effect.scoped);

      expect(yield* pending).toEqual([]);
    }),
  );

  it.effect("skips missed minutes on a late wake and realigns to the wall clock", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(midnight - 250);
      const clock = yield* Clock.Clock;
      let skippedMs = 0;

      const play = yield* HtmlPlay.make(CalendarClockTest, {}).pipe(
        Effect.provideService(Clock.Clock, {
          ...clock,
          currentTimeMillis: Effect.map(clock.currentTimeMillis, (now) => now + skippedMs),
        }),
      );

      yield* play.expect(sample).toHaveText("2026-12-02T07:59:59Z");
      skippedMs = 125_250;
      yield* TestClock.adjust(250);
      yield* play.expect(sample).toHaveText("2026-12-02T08:02:05Z");
      expect(yield* pending).toEqual([midnight + 54_750]);
      yield* TestClock.adjust(54_750);
      yield* play.expect(sample).toHaveText("2026-12-02T08:03:00Z");
    }),
  );
});
