import { Html } from "@effect/ui/html";
import { HtmlScene } from "@effect/ui/html/testing";
import { Calendar, CalendarEvents } from "@effect/ui-kit";
import { Locator } from "@effect/ui/testing";
import { expect, it } from "@effect/vitest";
import { DateTime, Effect, Schema } from "effect";
import { busyMonth, MiniMonthMarkup } from "./mini-month.cases.ts";
import { MiniMonthEvents, MiniMonthNoDeps, MiniMonthProps } from "../../src/ui/mini-month.ts";

const options = {
  elements: Html.vocabulary,
  view: (miniMonth: Parameters<typeof MiniMonthMarkup>[1], h: Html.Tags<never>) =>
    MiniMonthMarkup(h, miniMonth),
};

it.effect(
  "adds a description to busy dates and preserves Calendar's selection and display zone",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(MiniMonthNoDeps, busyMonth, options);

      scene.expect(Locator.attr("data-view", "mini-month")).toHaveCount(1);
      scene.expect(Locator.attr("data-has-events")).toHaveCount(3);
      scene.expect(Locator.attr("aria-label", "Thursday, November 5, 2026")).toHaveAttributes({
        "aria-description": "Has events",
        "data-selected": "",
        "data-today": false,
      });
      scene.expect(Locator.attr("aria-label", "Sunday, November 1, 2026")).toHaveAttributes({
        "aria-current": "date",
        "data-weekend": "",
        "aria-description": false,
      });
      scene
        .childEmit(Calendar, CalendarEvents.Picked({ date: DateTime.makeUnsafe("2026-11-05") }))
        .emitted(MiniMonthEvents.PressedDay({ day: "2026-11-05" }))
        .childEmit(
          Calendar,
          CalendarEvents.RequestedMonth({ month: DateTime.makeUnsafe("2026-12-01") }),
        )
        .emitted(MiniMonthEvents.RequestedMonth({ month: "2026-12" }));
    }),
);

it("accepts only supported display months", () => {
  const isProps = Schema.is(MiniMonthProps);

  expect(isProps({ ...busyMonth, month: "0000-12" })).toBe(false);
  expect(isProps({ ...busyMonth, month: "9999-01" })).toBe(false);
});

it.effect("disables outward paging controls and padding dates at both limits", () =>
  Effect.gen(function* () {
    const first = yield* HtmlScene.make(
      MiniMonthNoDeps,
      { ...busyMonth, month: "0001-01" },
      options,
    );

    const last = yield* HtmlScene.make(
      MiniMonthNoDeps,
      { ...busyMonth, month: "9998-12" },
      options,
    );

    first.expect(Locator.attr("data-part", "previous")).toBeDisabled();
    first.expect(Locator.attr("data-part", "next")).toBeDisabled(false);
    first.expect(Locator.attr("aria-label", "Sunday, December 31, 1")).toBeDisabled();
    last.expect(Locator.attr("data-part", "previous")).toBeDisabled(false);
    last.expect(Locator.attr("data-part", "next")).toBeDisabled();
    last.expect(Locator.attr("aria-label", "Friday, January 1, 9999")).toBeDisabled();
  }),
);
