import { Html } from "@effect/ui/html";
import { HtmlScene } from "@effect/ui/html/testing";
import { Calendar, CalendarEvents } from "@effect/ui-kit";
import { Locator } from "@effect/ui/testing";
import { it } from "@effect/vitest";
import { DateTime, Effect } from "effect";
import { busyMonth, MiniMonthMarkup } from "./mini-month.cases.ts";
import { MiniMonthEvents, MiniMonthNoDeps } from "./mini-month.ts";

it.effect(
  "adds a description to busy dates and preserves Calendar's selection and display zone",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(MiniMonthNoDeps, busyMonth, {
        elements: Html.vocabulary,
        view: (miniMonth, h: Html.Tags<never>) => MiniMonthMarkup(h, miniMonth),
      });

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
