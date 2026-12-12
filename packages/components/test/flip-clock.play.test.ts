import { Clock, Effect } from "effect";
import { TestClock } from "effect/testing";
import { HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { expect, it } from "@effect/vitest";
import { FlipClockCases } from "./flip-clock.cases.ts";

const root = Locator.attr("data-flip-clock-root");

const pending = TestClock.testClockWith((clock) =>
  Effect.sync(() => clock.stateUnsafe().sleeps.map(([deadline]) => deadline)),
);

const midnight = Date.parse("2026-12-02T00:00:00Z");

it.layer(TestHost.layer())("FlipClock time", (it) => {
  it.effect("changes only the digits that roll over on each aligned second", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(midnight - 1_250);
      const play = yield* HtmlPlay.fromCase(FlipClockCases.utc);
      yield* play.expect(root).toHaveText("23:59:58");
      expect(yield* pending).toEqual([midnight - 1_000]);

      yield* TestClock.adjust(249);
      yield* play.expect(root).toHaveText("23:59:58");

      yield* TestClock.adjust(1);
      yield* play.expect(root).toHaveText("23:59:59");
      yield* play.expect(Locator.attr("data-from")).toHaveCount(1);
      yield* play.expect(Locator.attr("data-from", "8")).toHaveText("9");

      yield* TestClock.adjust(1_000);
      yield* play.expect(root).toHaveText("00:00:00");
      yield* play.expect(Locator.attr("data-from")).toHaveCount(6);
      expect(yield* pending).toEqual([midnight + 1_000]);
    }),
  );

  it.effect("uses local minute boundaries and resolves the DST jump in the chosen zone", () =>
    Effect.gen(function* () {
      const springForward = Date.parse("2026-03-08T10:00:00Z");
      yield* TestClock.setTime(springForward - 30_250);
      const play = yield* HtmlPlay.fromCase(FlipClockCases.pacific);
      yield* play.expect(root).toHaveText(/01:59\s+AM/u);
      expect(yield* pending).toEqual([springForward]);

      yield* TestClock.adjust(30_249);
      yield* play.expect(root).toHaveText(/01:59\s+AM/u);

      yield* TestClock.adjust(1);
      yield* play.expect(root).toHaveText(/03:00\s+AM/u);
      expect(yield* pending).toEqual([springForward + 60_000]);
    }),
  );

  it.effect("falls back independently for an invalid locale or time zone", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(midnight);
      const props = { locale: "en_US", timeZone: "Asia/Tokyo", hour12: false };
      const play = yield* HtmlPlay.make(FlipClockCases.utc.component, props);

      const expected = (locale: string | undefined, timeZone?: string) =>
        new Intl.DateTimeFormat(locale, {
          timeZone,
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        }).format(midnight);

      yield* play.expect(root).toHaveText(expected(undefined, "Asia/Tokyo"));
      play.root.setProps({ ...props, locale: "ar-EG", timeZone: "Invalid/Zone" });
      yield* play.expect(root).toHaveText(expected("ar-EG"));
    }),
  );

  it.effect("resamples when the displayed precision changes", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(midnight - 3_250);
      const fixture = FlipClockCases.utc;
      const props = { ...fixture.props, showSeconds: false };
      const play = yield* HtmlPlay.make(fixture.component, props);
      yield* play.expect(root).toHaveText("23:59");
      expect(yield* pending).toEqual([midnight]);

      yield* TestClock.adjust(1_000);
      play.root.setProps({ ...props, showSeconds: true });
      yield* play.expect(root).toHaveText("23:59:57");
      yield* play.expect(Locator.attr("data-from")).toHaveCount(0);
      expect(yield* pending).toEqual([midnight - 2_000]);
    }),
  );

  it.effect("jumps over missed ticks and realigns after a late wake or backward correction", () =>
    TestClock.testClockWith((clock) =>
      Effect.gen(function* () {
        let offset = 0;
        const wallTime = () => clock.currentTimeMillisUnsafe() + offset;

        const wallClock = {
          ...clock,
          currentTimeMillisUnsafe: wallTime,
          currentTimeMillis: Effect.sync(wallTime),
        };

        yield* clock.setTime(midnight - 250);

        const play = yield* HtmlPlay.fromCase(FlipClockCases.utc).pipe(
          Effect.provideService(Clock.Clock, wallClock),
        );

        offset = 5_350;
        yield* clock.adjust(250);
        yield* play.expect(root).toHaveText("00:00:05");
        yield* play.expect(Locator.attr("data-from")).toHaveCount(0);
        expect(yield* pending).toEqual([midnight + 650]);

        yield* clock.adjust(650);
        yield* play.expect(root).toHaveText("00:00:06");
        yield* play.expect(Locator.attr("data-from", "5")).toHaveText("6");

        offset = -3_000;
        yield* clock.adjust(1_000);
        yield* play.expect(root).toHaveText("23:59:58");
        yield* play.expect(Locator.attr("data-from")).toHaveCount(0);
        expect(yield* pending).toEqual([midnight + 2_000]);
      }),
    ),
  );

  it.effect("keeps no timer while hidden or unmounted and samples immediately on return", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(midnight - 250);
      yield* TestHost.setVisible(false);

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(FlipClockCases.utc);
        expect(yield* pending).toEqual([]);

        yield* TestHost.setVisible(true);
        yield* play.expect(root).toHaveText("23:59:59");
        expect(yield* pending).toEqual([midnight]);

        yield* TestHost.setVisible(false);
        yield* play.expect(root).toHaveText("23:59:59");
        expect(yield* pending).toEqual([]);
        yield* TestClock.adjust(5_900);
        yield* play.expect(root).toHaveText("23:59:59");

        yield* TestHost.setVisible(true);
        yield* play.expect(root).toHaveText("00:00:05");
        yield* play.expect(Locator.attr("data-from")).toHaveCount(0);
        expect(yield* pending).toEqual([midnight + 6_000]);
      }).pipe(Effect.scoped);

      expect(yield* pending).toEqual([]);
    }),
  );
});
