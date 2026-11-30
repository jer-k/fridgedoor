import { Html } from "@effect/ui/html";
import { HtmlScene } from "@effect/ui/html/testing";
import { Locator } from "@effect/ui/testing";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { apiaMonth, denseMonth, householdMonth, MonthMarkup } from "./month.cases.ts";
import { MonthGridEvents, MonthGridNoDeps } from "./month.ts";

const options = {
  elements: Html.vocabulary,
  view: (monthGrid: Parameters<typeof MonthMarkup>[1], h: Html.Tags<never>) =>
    MonthMarkup(h, monthGrid),
};

it.effect(
  "exposes a grid, independent day states, and native overflow and occurrence presses",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(
        MonthGridNoDeps,
        {
          ...denseMonth,
          selectedDay: "2026-11-01",
        },
        options,
      );

      const day = Locator.attr("aria-label", "Sunday, November 1, 2026");
      scene.expect(Locator.attr("role", "grid")).toHaveAttribute("aria-label", "November 2026");
      scene.expect(day).toHaveAttributes({
        "aria-current": "date",
        "data-today": "",
        "data-selected": "",
        "data-weekend": "",
        tabindex: "0",
      });
      scene
        .click(day)
        .emitted(MonthGridEvents.PressedDay({ day: "2026-11-01" }))
        .click(Locator.text("Maya’s birthday", { exact: true }))
        .emitted(
          MonthGridEvents.PressedOccurrence({
            day: "2026-11-01",
            calendarId: "test-calendar",
            occurrenceId: "birthday",
          }),
        )
        .click(Locator.attr("aria-label", "2 more events, Sunday, November 1, 2026"))
        .emitted(MonthGridEvents.PressedOverflow({ day: "2026-11-01" }));
    }),
);

it.effect("marks continuation segments across week rows", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(MonthGridNoDeps, householdMonth, options);

    scene
      .expect(Locator.attr("aria-label", "Coastal road trip, All day, Friday, November 6, 2026"))
      .toHaveAttribute("data-continues-after", "");
    scene
      .expect(Locator.attr("aria-label", "Coastal road trip, Continues, Sunday, November 8, 2026"))
      .toHaveAttribute("data-continues-before", "");
  }),
);

it.effect("leaves the skipped Apia day between two separate timed bars", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(MonthGridNoDeps, apiaMonth, options);

    scene.expect(Locator.text("Across the date line", { exact: true })).toHaveCount(2);
    scene.expect(Locator.attr("data-continues-before")).toHaveCount(1);
    scene.expect(Locator.attr("data-continues-after")).toHaveCount(1);
    scene
      .expect(Locator.attr("aria-label", "Friday, December 30, 2011"))
      .toHaveAttributes({ "aria-current": false, "data-past": "" });
    scene
      .expect(Locator.attr("aria-label", "Saturday, December 31, 2011"))
      .toHaveAttribute("aria-current", "date");
  }),
);
