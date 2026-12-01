import { Html, HtmlCommand } from "@effect/ui/html";
import { HtmlScene } from "@effect/ui/html/testing";
import { Locator } from "@effect/ui/testing";
import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { AgendaMarkup, dstDay, multiDay } from "./agenda.cases.ts";
import { AgendaEvents, AgendaNoDeps } from "../../src/ui/agenda.ts";

const options = {
  elements: Html.vocabulary,
  view: (agenda: Parameters<typeof AgendaMarkup>[1], h: Html.Tags<never>) =>
    AgendaMarkup(h, agenda),
};

const sunday = Locator.attr("aria-label", "Sunday, November 1, 2026");

const monday = Locator.attr("aria-label", "Monday, November 2, 2026");

const birthday = Locator.attr("aria-label", "All day, Maya’s birthday");

const birthdayTarget = { day: "2026-11-01", calendarId: "test-calendar", occurrenceId: "birthday" };

describe("Agenda parts", () => {
  it.effect("renders a labelled day list, accessible event times, and independent flags", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(
        AgendaNoDeps,
        { ...multiDay, selectedOccurrence: birthdayTarget },
        options,
      );

      s.expect(Locator.attr("data-fridgedoor-calendar")).toHaveAttributes({
        "data-part": "root",
        "data-view": "agenda",
      });
      s.expect(Locator.attr("data-part", "event-list")).toHaveCount(2);
      s.expect(sunday).toHaveAttributes({ tabindex: "0", "aria-current": "date" });
      s.expect(monday).toHaveAttributes({ tabindex: "-1", "aria-current": false });
      s.expect(Locator.attr("data-continues-before")).toHaveCount(3);
      s.expect(
        Locator.attr("aria-label", "10:00 AM – 12:00 PM, Library volunteer shift"),
      ).toHaveCount(1);
      s.focus(birthday)
        .expect(birthday)
        .toHaveAttributes({
          "data-all-day": "",
          "data-today": "",
          "data-selected": "",
          "data-focused": "",
          "data-continues-after": false,
          style: /--fd-calendar-event-accent:.*--fd-calendar-event-bg:.*--fd-calendar-event-text:/,
        });
    }),
  );

  it.effect("shows and announces both offsets when a timed event crosses the fold", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(AgendaNoDeps, dstDay, options);
      const range = "1:50 AM GMT-7 – 1:10 AM GMT-8";

      s.expect(Locator.text(range, { exact: true })).toHaveAttribute("data-part", "event-time");
      s.expect(Locator.attr("aria-label", `${range}, Fall-back walk`)).toHaveCount(1);
    }),
  );

  it.effect("exposes selected days and occurrences as pressed buttons", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(
        AgendaNoDeps,
        { ...multiDay, selectedDay: "2026-11-02", selectedOccurrence: birthdayTarget },
        options,
      );

      s.expect(sunday).toHaveAttributes({
        "aria-current": "date",
        "aria-pressed": "false",
        "data-selected": false,
      });
      s.expect(monday).toHaveAttributes({
        "aria-current": false,
        "aria-pressed": "true",
        "data-selected": "",
      });
      s.expect(birthday).toHaveAttributes({ "aria-pressed": "true", "data-selected": "" });
      s.expect(
        Locator.attr("aria-label", "10:00 AM – 12:00 PM, Library volunteer shift"),
      ).toHaveAttributes({ "aria-pressed": "false", "data-selected": false });
    }),
  );

  it.effect("dispatches native clicks and navigates the rendered buttons by key", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(AgendaNoDeps, multiDay, options);

      s.click(sunday)
        .emitted(AgendaEvents.PressedDay({ day: "2026-11-01" }))
        .click(birthday)
        .emitted(AgendaEvents.PressedOccurrence(birthdayTarget))
        .focus(sunday)
        .keydown(sunday, "ArrowRight")
        .resolve(HtmlCommand.Focus, { found: true })
        .blur(sunday)
        .focus(monday);
      s.expect(monday).toHaveAttributes({ tabindex: "0", "data-focused": "" });
      s.blur(monday);
      s.expect(monday).toHaveAttributes({ tabindex: "0", "data-focused": false });
    }),
  );

  it.effect("exposes an empty part for a range with no events", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(AgendaNoDeps, { ...multiDay, occurrences: [] }, options);

      s.expect(Locator.attr("data-part", "empty")).toHaveText("No events in this range.");
      s.expect(Locator.tag("button")).toHaveCount(0);
    }),
  );
});
