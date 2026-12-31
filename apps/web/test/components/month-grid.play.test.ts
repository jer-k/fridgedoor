import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { MonthGridEvents } from "../../src/components/month-grid.ts";
import { MonthGridExampleCases } from "./month-grid.cases.ts";

it.layer(TestHost.layer())("Orchard month grid", (it) => {
  it.effect("renders date states, weekday headers and continuation lanes from the calendar", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MonthGridExampleCases.wall);

      const today = HtmlLocator.role("button", {
        name: /^Wednesday, April 8, 2026/,
      });

      const outside = HtmlLocator.role("button", { name: "Sunday, March 29, 2026" });
      const first = HtmlLocator.role("button", { name: /^Coastal road trip, All day/ });
      const continuation = HtmlLocator.role("button", { name: /^Coastal road trip, Continues/ });

      yield* play
        .expect(HtmlLocator.role("grid", { name: "April 2026" }))
        .toHaveAttribute("data-density", "wall");
      yield* play.expect(Locator.className("fd-month-grid")).toExist();
      yield* play.expect(HtmlLocator.role("columnheader")).toHaveCount(7);
      yield* play.expect(HtmlLocator.role("rowheader")).toHaveCount(0);
      yield* play.expect(today).toHaveAttributes({
        "aria-current": "date",
        "data-selected": "",
        tabindex: "0",
      });
      yield* play.expect(outside).toHaveAttributes({
        "data-outside-month": "",
        "data-weekend": "",
        tabindex: "-1",
      });
      yield* play.expect(first).toHaveAttribute("data-continues-after", "");
      yield* play.expect(continuation).toHaveAttribute("data-continues-before", "");
    }),
  );

  it.effect("forwards full press and month request payloads with controlled selection", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MonthGridExampleCases.busy);
      const day = HtmlLocator.role("button", { name: "Thursday, April 9, 2026" });
      const occurrence = HtmlLocator.role("button", { name: /^Swim practice, 12:00 PM/ });

      const overflow = HtmlLocator.role("button", {
        name: "2 more events, Wednesday, April 8, 2026",
      });

      yield* play.expect(overflow).toHaveText("+2 more");
      yield* play.expect(HtmlLocator.role("button", { name: /^Piano lesson/ })).toHaveCount(0);

      yield* play.click(day);
      yield* play.click(occurrence);
      yield* play.click(overflow);
      yield* play.expect(day).toHaveAttribute("data-selected", "");
      yield* play.expect(occurrence).toHaveAttribute("aria-pressed", "true");
      yield* play.expect(HtmlLocator.role("status")).toHaveText("More events · 2026-04-08");
      yield* play.keydown(day, "PageDown");

      expect(play.root.emitted).toEqual([
        MonthGridEvents.PressedDay({ day: "2026-04-09" }),
        MonthGridEvents.PressedOccurrence({
          day: "2026-04-08",
          calendarId: "family",
          occurrenceId: "swim",
        }),
        MonthGridEvents.PressedOverflow({ day: "2026-04-08" }),
        MonthGridEvents.RequestedMonth({ month: "2026-05", day: "2026-05-09" }),
      ]);
      yield* play.expect(HtmlLocator.role("grid", { name: "May 2026" })).toExist();
    }),
  );

  it.effect("keeps the roving focus when a parent accepts a month request", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MonthGridExampleCases.controlled);

      const april = HtmlLocator.role("button", {
        name: /^Wednesday, April 8, 2026/,
      });

      const may = HtmlLocator.role("button", { name: "Friday, May 8, 2026" });

      yield* play.focus(april);
      yield* play.keydown(april, "PageDown");

      yield* play.expect(HtmlLocator.role("grid", { name: "May 2026" })).toExist();
      yield* play.expect(may).toBeFocused();
      yield* play.expect(may).toHaveAttribute("tabindex", "0");
      yield* play.click(may);
      yield* play.expect(may).toHaveAttribute("data-selected", "");
    }),
  );
});
