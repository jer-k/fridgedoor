import { Html } from "effect/ui/html";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import {
  apiaMonth,
  decemberMonth,
  denseMonth,
  emptyMonth,
  householdMonth,
  MonthMarkup,
} from "./month.cases.ts";
import { MonthGridEvents, MonthGridNoDeps, MonthGridProps } from "../../src/ui/month.ts";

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
      scene
        .expect(Locator.attr("data-calendar-day", "2026-11-01"))
        .toHaveAttribute("role", "gridcell");
      scene
        .expect(Locator.text("Maya’s birthday", { exact: true }))
        .toHaveAttribute("data-calendar-occurrence", JSON.stringify(["test-calendar", "birthday"]));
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

it.effect("counts each occurrence on its local dates even when every event row is hidden", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(
      MonthGridNoDeps,
      { ...decemberMonth, showEventCounts: true, maxVisible: 0 },
      options,
    );

    const friday = Locator.attr("aria-label", "Friday, December 18, 2026, 6 events");

    scene.expect(friday).toHaveCount(1);
    scene
      .expect(Locator.attr("aria-label", "Saturday, December 19, 2026, 2 events"))
      .toHaveCount(1);
    scene.expect(Locator.attr("aria-label", "Tuesday, December 22, 2026, 1 event")).toHaveCount(1);
    scene.expect(Locator.attr("aria-label", "Wednesday, December 16, 2026")).toHaveCount(1);
    scene.expect(Locator.attr("data-part", "event")).toHaveCount(0);
    scene.click(friday).emitted(MonthGridEvents.PressedDay({ day: "2026-12-18" }));
  }),
);

it.effect("draws one band per week for a trip and leaves same-title occurrences separate", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(
      MonthGridNoDeps,
      { ...decemberMonth, maxVisible: 6 },
      options,
    );

    scene.expect(Locator.attr("data-spans-days")).toHaveCount(2);
    scene
      .expect(Locator.attr("aria-label", "Family trip, All day, Thursday, December 17, 2026"))
      .toHaveAttributes({ "data-spans-days": "", "data-continues-after": "" });
    scene
      .expect(Locator.attr("aria-label", "Family trip, Continues, Sunday, December 20, 2026"))
      .toHaveAttributes({ "data-spans-days": "", "data-continues-before": "" });

    const readings = scene.all(Locator.text("Reading challenge", { exact: true }));
    expect(readings).toHaveLength(15);
    expect(new Set(readings.map(({ attrs }) => attrs?.["data-calendar-occurrence"])).size).toBe(15);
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

it.effect("numbers Sunday-first rows by their Monday across the ISO week-year boundary", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(
      MonthGridNoDeps,
      { ...emptyMonth, month: "2021-01", showWeekNumbers: true },
      options,
    );

    const rows = scene.all(Locator.attr("data-part", "week-row"));

    expect(
      rows.slice(0, 2).map((row) => {
        const day = Locator.attr("data-part", "day-number").all(row)[0];
        const week = Locator.attr("role", "rowheader").all(row)[0];

        return [day?.attrs?.["aria-label"], week && Locator.textOf(week)];
      }),
    ).toEqual([
      ["Sunday, December 27, 2020", "53"],
      ["Sunday, January 3, 2021", "1"],
    ]);
  }),
);

it("accepts only supported display months", () => {
  const isProps = Schema.is(MonthGridProps);

  expect(isProps({ ...emptyMonth, month: "0000-12" })).toBe(false);
  expect(isProps({ ...emptyMonth, month: "9999-01" })).toBe(false);
});

it.effect("disables padding dates outside the display range", () =>
  Effect.gen(function* () {
    const first = yield* HtmlScene.make(
      MonthGridNoDeps,
      { ...emptyMonth, month: "0001-01" },
      options,
    );

    const last = yield* HtmlScene.make(
      MonthGridNoDeps,
      { ...emptyMonth, month: "9998-12" },
      options,
    );

    first.expect(Locator.attr("aria-label", "Sunday, December 31, 1")).toBeDisabled();
    first.expect(Locator.attr("aria-label", "Monday, January 1, 1")).toBeDisabled(false);
    last.expect(Locator.attr("aria-label", "Friday, January 1, 9999")).toBeDisabled();
    last.expect(Locator.attr("aria-label", "Thursday, December 31, 9998")).toBeDisabled(false);
  }),
);
