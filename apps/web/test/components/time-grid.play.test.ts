import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { TimeGridEvents } from "../../src/components/time-grid.ts";
import { OrchardTimeGridCases } from "./time-grid.cases.ts";

const wednesday = "Wednesday, October 14, 2026";

const thursday = "Thursday, October 15, 2026";

it.layer(TestHost.layer())("Orchard time grid", (it) => {
  it.effect("keeps overlapping occurrences named and accepts selection from its consumer", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(OrchardTimeGridCases.day);
      const repair = HtmlLocator.role("button", { name: "9:00 AM – 11:00 AM, Bike tune-up" });
      const dentist = HtmlLocator.role("button", { name: "9:15 AM – 10:15 AM, Dentist" });
      const schedule = Locator.attr("data-part", "schedule");

      yield* play
        .expect(schedule)
        .toHaveAttribute("style", /\+ 4 \* var\(--fd-time-grid-event-lane\)/);
      yield* play.expect(repair).toHaveAttribute("aria-pressed", "false");
      yield* play.click(repair);
      yield* play.expect(repair).toHaveAttribute("aria-pressed", "true");
      yield* play.expect(dentist).toHaveAttribute("aria-pressed", "false");
      expect(play.root.emitted).toEqual([
        TimeGridEvents.PressedOccurrence({
          day: "2026-10-14",
          calendarId: "household",
          occurrenceId: "repair",
        }),
      ]);
    }),
  );

  it.effect("preserves day, all-day overflow and week navigation events", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(OrchardTimeGridCases.narrow);
      const header = HtmlLocator.role("button", { name: wednesday });
      const next = HtmlLocator.role("button", { name: thursday });
      const overflow = HtmlLocator.role("button", { name: `+1 more, ${wednesday}` });
      const spanning = HtmlLocator.role("button", { name: "All day, School break" });

      yield* play.expect(header).toHaveAttribute("aria-current", "date");
      yield* play.expect(spanning).toHaveAttribute("data-continues-before", "");
      yield* play.click(overflow);
      yield* play.click(header);
      yield* play.expect(header).toHaveAttribute("aria-pressed", "true");
      yield* play.keydown(header, "ArrowRight");
      yield* play.expect(next).toBeFocused();
      yield* play.keydown(next, "PageDown");
      expect(play.root.emitted).toEqual([
        TimeGridEvents.PressedOverflow({ day: "2026-10-14", hiddenCount: 1 }),
        TimeGridEvents.PressedDay({ day: "2026-10-14" }),
        TimeGridEvents.RequestedWeek({ startDay: "2026-10-20", day: "2026-10-22" }),
      ]);
    }),
  );

  it.effect("keeps the toolbar action and date controls available together", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(OrchardTimeGridCases["calendar-week"]);
      const status = HtmlLocator.role("status", { name: "Last action" });
      const header = HtmlLocator.role("button", { name: wednesday });

      yield* play
        .expect(HtmlLocator.role("button", { name: "Scroll to now" }))
        .toHaveText("Scroll to now");
      yield* play.click(HtmlLocator.role("button", { name: "Chores" }));
      yield* play.expect(status).toHaveText("Chores requested");
      yield* play.click(header);
      yield* play.expect(header).toHaveAttribute("aria-pressed", "true");
      yield* play.expect(status).toHaveText("2026-10-14");
      expect(play.root.emitted).toEqual([TimeGridEvents.PressedDay({ day: "2026-10-14" })]);
    }),
  );

  it.effect("reports the resolved instant when a spring-forward slot is pressed", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(OrchardTimeGridCases["spring-forward"]);
      const slot = HtmlLocator.role("button", { name: "2:30 AM, Sunday, March 8, 2026" });

      yield* play.click(slot);
      yield* play.expect(slot).toHaveAttribute("aria-pressed", "true");
      expect(play.root.emitted).toEqual([
        TimeGridEvents.PressedSlot({
          day: "2026-03-08",
          minutes: 150,
          instant: "2026-03-08T10:00:00Z",
        }),
      ]);
    }),
  );
});
