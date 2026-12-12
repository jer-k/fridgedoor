import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { CalendarPagerCases } from "./calendar-pager.cases.ts";

const pager = HtmlLocator.role("region", { name: "Household calendar" });

const activePeriod = Locator.attr("data-current", "");

const next = HtmlLocator.role("button", { name: "Next month" });

it.layer(TestHost.layer())("CalendarPager", (it) => {
  it.effect(
    "keeps the owner in control and renders neighboring periods around the active one",
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(CalendarPagerCases.months);
        yield* play.expect(pager).toHaveAttribute("tabindex", "0");
        yield* play.expect(activePeriod).toHaveText(/December 2026/);

        for (const offset of ["-1", "1"]) {
          const neighboringPeriod = Locator.attr("data-offset", offset);
          yield* play.expect(neighboringPeriod).toHaveAttribute("aria-hidden", "true");
          yield* play.expect(neighboringPeriod).toHaveAttribute("inert", "");
        }

        yield* play.expect(HtmlLocator.role("heading", { name: "November 2026" })).toBeAbsent();
        yield* play.keydown(pager, "PageDown");
        yield* play.expect(activePeriod).toHaveText(/January 2027/);
        yield* play.click(next);
        yield* play.expect(activePeriod).toHaveText(/February 2027/);
        yield* play.expect(Locator.attr("data-offset", "1")).toBeAbsent();
        yield* play.expect(next).toBeDisabled();
      }),
  );

  it.effect("leaves nested schedule keys and event controls with the calendar content", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(CalendarPagerCases["native-scroller"]);
      const schedule = HtmlLocator.role("region", { name: "Schedule" });
      const event = HtmlLocator.role("button", { name: "Winter fair" });

      yield* play.expect(schedule).toHaveAttribute("data-swipe-ignore", "");
      yield* play.keydown(schedule, "PageDown");
      yield* play.expectIgnored();
      yield* play.keydown(event, "ArrowRight", { alt: true });
      yield* play.expectIgnored();
      yield* play.click(event);
      yield* play.expect(event).toHaveAttribute("aria-expanded", "true");
      yield* play.expect(activePeriod).toHaveText(/December 2026/);
    }),
  );

  it.effect("uses logical direction and lets the owner decline a request", () =>
    Effect.gen(function* () {
      const rtl = yield* HtmlPlay.fromCase(CalendarPagerCases.rtl);
      yield* rtl.expect(pager).toHaveAttribute("dir", "rtl");
      yield* rtl.keydown(pager, "ArrowLeft", { alt: true });
      yield* rtl.expect(activePeriod).toHaveText(/January 2027/);

      const held = yield* HtmlPlay.fromCase(CalendarPagerCases["held-period"]);
      yield* held.keydown(pager, "PageDown");
      yield* held.expect(activePeriod).toHaveText(/December 2026/);
      yield* held.click(next);
      yield* held.expect(activePeriod).toHaveText(/January 2027/);
    }),
  );
});
