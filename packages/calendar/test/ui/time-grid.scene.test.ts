import { Html, HtmlCommand } from "effect/ui/html";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import {
  TimeGridMarkup,
  dense,
  emptyGrid,
  foldGrid,
  groupedGrid,
  multiDayGrid,
} from "./time-grid.cases.ts";
import { ObserveTimeGridColumn } from "../../src/ui/time-grid-fit.ts";
import { ReadTimeGridScrollTime, ScrollTimeGrid } from "../../src/ui/time-grid-state.ts";
import { TimeGridEvents, TimeGridMessage, TimeGridNoDeps } from "../../src/ui/time-grid.ts";

const options = {
  elements: Html.vocabulary,
  view: (timeGrid: Parameters<typeof TimeGridMarkup>[1], h: Html.Tags<never>) =>
    TimeGridMarkup(h, timeGrid),
};

const label = (name: string) => Locator.attr("aria-label", name);

const sunday = "Sunday, November 1, 2026";

const monday = "Monday, November 2, 2026";

describe("TimeGrid parts", () => {
  it.effect("distinguishes same-day groups by time and emits the pressed group's key", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(
        TimeGridNoDeps,
        {
          ...groupedGrid,
          labels: {
            groupedEvents: "{count} appointments",
            groupedEventsA11y: "{date}: {range}, {events}",
          },
        },
        options,
      );

      s.mounted(ObserveTimeGridColumn, { lanes: 1.5 });
      const morning = label(`${sunday}: 9:00 AM – 11:00 AM, 2 appointments`);
      const afternoon = label(`${sunday}: 1:00 PM – 1:50 PM, 2 appointments`);

      s.expect(morning).toHaveText("2 appointments");
      s.expect(afternoon).toHaveText("2 appointments");
      s.expect(Locator.attr("data-part", "grouped-interval")).toHaveCount(4);
      s.click(afternoon).emitted(
        TimeGridEvents.PressedDay({
          day: groupedGrid.startDay,
          groupKey: JSON.stringify([groupedGrid.startDay, "timed-group", 13 * 60]),
        }),
      );
      s.click(Locator.attr("data-part", "day-header")).emitted(
        TimeGridEvents.PressedDay({ day: groupedGrid.startDay }),
      );
    }),
  );

  it.effect("reports peak timed columns separately for each displayed day", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(
        TimeGridNoDeps,
        {
          ...emptyGrid,
          dayCount: 2,
          occurrences: dense,
        },
        {
          elements: Html.vocabulary,
          view: (grid, h) =>
            h.div.children(
              grid.days.map(({ day, eventColumnCount }) =>
                h.span.key(day).attr("data-day", day).children(String(eventColumnCount)),
              ),
            ),
        },
      );

      scene.expect(Locator.attr("data-day", "2026-11-01")).toHaveText("3");
      scene.expect(Locator.attr("data-day", "2026-11-02")).toHaveText("0");
    }),
  );

  it.effect(
    "labels fold-crossing events with both offsets and navigates between events and slots",
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(TimeGridNoDeps, foldGrid, options);
        const slot = label(`1:30 AM, ${sunday}`);
        const bakery = label("1:30 AM – 1:45 AM, Early bakery run");
        const walk = label("1:50 AM GMT-7 – 1:10 AM GMT-8, Fall-back walk");

        s.expect(walk).toHaveAttributes({ "data-part": "event", "aria-pressed": "false" });
        s.click(slot)
          .emitted(
            TimeGridEvents.PressedSlot({
              day: foldGrid.startDay,
              minutes: 90,
              instant: "2026-11-01T08:30:00Z",
            }),
          )
          .focus(slot)
          .keydown(slot, "ArrowDown")
          .resolve(HtmlCommand.Focus, { found: true })
          .focus(bakery);
        s.expect(bakery).toHaveAttribute("tabindex", "0");
        s.expect(slot).toHaveAttribute("tabindex", "-1");
      }),
  );

  it.effect("exposes stable slot, day, all-day and occurrence drop hooks", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(TimeGridNoDeps, foldGrid, {
        elements: Html.vocabulary,
        view: (grid, h) =>
          h.div.children(
            TimeGridMarkup(h, grid),
            grid
              .allDayStrip(h.div)
              .children(grid.days.map(({ day, allDayCell }) => allDayCell(h.div.key(day)))),
          ),
      });

      s.expect(label(`1:30 AM, ${sunday}`)).toHaveAttributes({
        "data-calendar-day": "2026-11-01",
        "data-calendar-minute": "90",
      });
      s.expect(Locator.attr("data-part", "day-column")).toHaveAttribute(
        "data-calendar-day",
        "2026-11-01",
      );
      s.expect(Locator.attr("data-part", "all-day-cell")).toHaveAttribute(
        "data-calendar-day",
        "2026-11-01",
      );
      s.expect(label("1:30 AM – 1:45 AM, Early bakery run")).toHaveAttribute(
        "data-calendar-occurrence",
        JSON.stringify(["test-calendar", "first"]),
      );
    }),
  );

  it.effect("requests neighboring weeks with the focus date and optional slot", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(
        TimeGridNoDeps,
        {
          ...foldGrid,
          view: "week",
          pageNavigation: true,
        },
        options,
      );

      const slot = label("1:30 AM, Monday, November 2, 2026");
      const event = label("1:30 AM – 1:45 AM, Early bakery run");

      s.keydown(slot, "PageUp").emitted(
        TimeGridEvents.RequestedWeek({ startDay: "2026-10-25", day: "2026-10-26", minutes: 90 }),
      );
      s.keydown(event, "PageDown").emitted(
        TimeGridEvents.RequestedWeek({ startDay: "2026-11-08", day: "2026-11-08" }),
      );
    }),
  );

  it.effect("marks the earlier fold slot past during the second occurrence of the hour", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(TimeGridNoDeps, foldGrid, options);
      s.click(label("Scroll to now"))
        .resolve(
          ReadTimeGridScrollTime,
          TimeGridMessage.ReadScrollTime({
            clockKey: JSON.stringify([foldGrid.zone, foldGrid.startDay, 1]),
            now: Date.parse("2026-11-01T09:10:00Z"),
          }),
        )
        .resolve(ScrollTimeGrid, undefined);

      const slot = label(`1:30 AM, ${sunday}`);
      s.expect(slot).toHaveAttribute("data-past", "");
      s.click(slot).emitted(
        TimeGridEvents.PressedSlot({
          day: foldGrid.startDay,
          minutes: 90,
          instant: "2026-11-01T08:30:00Z",
        }),
      );
    }),
  );

  it.effect("keeps today's marker, selection and the two continuation flags independent", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(TimeGridNoDeps, multiDayGrid, options);
      s.click(label("Scroll to now"))
        .resolve(
          ReadTimeGridScrollTime,
          TimeGridMessage.ReadScrollTime({
            clockKey: JSON.stringify(["America/Los_Angeles", "2026-11-01", 3]),
            now: Date.parse("2026-11-02T18:15:00Z"),
          }),
        )
        .resolve(ScrollTimeGrid, undefined);
      const headers = Locator.attr("data-part", "day-headers");
      s.expect(Locator.inside(headers, label(sunday))).toHaveAttribute("data-past", "");
      s.expect(Locator.inside(headers, label(monday))).toHaveAttributes({
        "aria-current": "date",
        "aria-pressed": "true",
        "data-today": "",
        "data-selected": "",
      });
      s.expect(Locator.attr("data-part", "now-line")).toHaveCount(1);
      s.expect(label("All day, Grandparents visiting")).toHaveAttribute(
        "data-continues-before",
        "",
      );
      s.expect(label("All day, Art camp")).toHaveAttribute("data-continues-after", "");
      s.click(label(`+1 more, ${monday}`)).emitted(
        TimeGridEvents.PressedOverflow({ day: "2026-11-02", hiddenCount: 1 }),
      );
    }),
  );
});
