import { assert, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { OrchardMiniMonthCases } from "./mini-month.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const grid = (name: string) => HtmlLocator.role("grid", { name });

it.layer(TestHost.layer())("Orchard MiniMonth", (it) => {
  it.effect("preserves the calendar's heading, localized labels and disabled controls", () =>
    Effect.gen(function* () {
      const fixture = OrchardMiniMonthCases["first-month"];
      assert.isDefined(fixture);
      const play = yield* HtmlPlay.fromCase(fixture);

      yield* play.expect(grid("January 1")).toExist();
      yield* play.expect(button("Back a month")).toBeDisabled();
      yield* play.expect(button("Forward a month")).toBeDisabled(false);
      yield* play.expect(Locator.attr("aria-description", "Scheduled events")).toHaveText("3");
      yield* play.expect(Locator.attr("aria-current", "date")).toHaveText("1");
      yield* play.expect(HtmlLocator.role("columnheader")).toHaveCount(7);

      const lastMonth = OrchardMiniMonthCases["last-month"];
      assert.isDefined(lastMonth);
      const last = yield* HtmlPlay.fromCase(lastMonth);
      yield* last.expect(button("Next month")).toBeDisabled();
      yield* last.expect(button("Previous month")).toBeDisabled(false);
      yield* last.expect(Locator.attr("data-selected", "")).toBeDisabled(false);
    }),
  );

  it.effect("keeps one day in the tab order and restores focus across a month request", () =>
    Effect.gen(function* () {
      const fixture = OrchardMiniMonthCases["busy-days"];
      assert.isDefined(fixture);
      const play = yield* HtmlPlay.fromCase(fixture);
      const selected = button("Thursday, November 5, 2026");
      const nextDay = button("Friday, November 6, 2026");
      const decemberDay = button("Sunday, December 6, 2026");

      yield* play.expect(selected).toHaveAttributes({
        tabindex: "0",
        "data-selected": "",
        "aria-description": "Has events",
      });
      yield* play.expect(Locator.attr("tabindex", "0")).toHaveCount(1);
      yield* play.focus(selected);
      yield* play.press("ArrowRight");
      yield* play.expect(nextDay).toBeFocused();
      yield* play.press("PageDown");
      yield* play.expect(grid("December 2026")).toExist();
      yield* play.expect(decemberDay).toBeFocused();
      yield* play.click(decemberDay);
      yield* play.expect(decemberDay).toHaveAttribute("data-selected", "");
      yield* play.expect(Locator.attr("aria-selected", "true")).toHaveText("6");
    }),
  );
});
