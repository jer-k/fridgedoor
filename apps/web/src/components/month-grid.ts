import {
  MonthGrid as CalendarMonthGrid,
  MonthGridEvents as CalendarMonthGridEvents,
  MonthGridProps as CalendarMonthGridProps,
} from "@fridgedoor/calendar/ui/month";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import "@fridgedoor/calendar/ui/base.css";
import "./month-grid.css";

/** Calendar display, expanded occurrences and controlled selection. Omit density to inherit Orchard sizing. */
export const MonthGridProps = Schema.Struct({
  ...CalendarMonthGridProps.fields,
  density: Schema.optionalKey(Schema.Literals(["standard", "wall"])),
});

/** Decoded inputs to the household month grid. */
export type MonthGridProps = typeof MonthGridProps.Type;

/** Date, occurrence and overflow presses, plus keyboard requests for a different month. */
export const MonthGridEvents = CalendarMonthGridEvents;

/** Decoded events emitted to the parent. */
export type MonthGridEvents = typeof MonthGridEvents.Type;

/**
 * Render the Orchard month grid. The parent supplies the display month, clock,
 * time zone and occurrences, and updates selection in response to presses.
 * Handle `PressedOverflow` to show that date's events. To accept a
 * `RequestedMonth`, update `month` on the same instance so focus follows the request.
 */
export const MonthGridNoDeps = Html.component({
  name: "AppMonthGrid",
  props: MonthGridProps,
  model: Schema.Struct({}),
  message: MonthGridEvents,
  events: MonthGridEvents,
  restore: false,
}).make({
  init: () => ({}),
  update: ($, event) => $.emit(event),
  view: (h) => {
    const { density, ...calendar } = h.props;

    return CalendarMonthGrid(h, {
      props: calendar,
      onEmit: (event) => event,
      view: (monthGrid) =>
        monthGrid
          .root(h.div.class("fd-month-grid"))
          .attr("data-density", density)
          .children(
            monthGrid.header(h.div).children(
              monthGrid.weekNumberHeader?.(h.div).children(monthGrid.weekLabel),
              monthGrid.weekdays.map(({ weekdayHeader, label }) =>
                weekdayHeader(h.div).children(label),
              ),
            ),
            monthGrid.weeks.map(({ key, weekRow, weekNumber, days }) =>
              weekRow(h.div.key(key)).children(
                weekNumber?.part(h.div).children(weekNumber.label),
                days.map(({ day, dayCell, dayNumber, label, events, overflow }) =>
                  dayCell(h.div.key(day)).children(
                    dayNumber(h.button).children(
                      h.span.class("fd-month-grid-date").children(label),
                    ),
                    events.map(({ key: eventKey, event, title }) =>
                      event(h.button.key(eventKey)).children(title),
                    ),
                    overflow?.trigger(h.button).children(overflow.label),
                  ),
                ),
              ),
            ),
          ),
    });
  },
});

/** Orchard-styled calendar month grid. */
export const MonthGrid = MonthGridNoDeps;
