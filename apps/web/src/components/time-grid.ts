import {
  TimeGrid as CalendarTimeGrid,
  type TimeGridEvents,
  type TimeGridProps,
} from "@fridgedoor/calendar/ui/time-grid";
import type { Component, View } from "effect/ui";
import type { Html } from "effect/ui/html";
import "@fridgedoor/calendar/ui/base.css";
import "./time-grid.css";

export {
  calendarOccurrenceId,
  TimeGridEvents,
  TimeGridProps,
} from "@fridgedoor/calendar/ui/time-grid";

/** Inputs and event handlers for a controlled calendar. Give sibling grids distinct stable keys. */
export type TimeGridOptions<M> = View.Child.Options<TimeGridProps, typeof TimeGridEvents.Type, M>;

type GridParts = Component.Headless.Parts<typeof CalendarTimeGrid>;

const eventWidth = /(?:^|;)--fd-calendar-event-width:([^;]+)/u;

/** Use the package's packed event fractions to reserve a touch target for every lane. */
function eventLanes(buttons: ReadonlyArray<Pick<View.ElementBuilder<never>, "elementAttrs">>) {
  return buttons.reduce((lanes, { elementAttrs }) => {
    const width = Number(eventWidth.exec(elementAttrs["style"] ?? "")?.[1]);

    return width > 0 ? Math.max(lanes, 1 / width) : lanes;
  }, 1);
}

function timeGridView<M>(h: Html.H<M>, grid: GridParts) {
  const eventButton = (event: GridParts["allDayEvents"][number]) =>
    event
      .button(h.button.key(event.key))
      .children(
        event.titlePart(h.span).attr("dir", "auto").children(event.title),
        !event.allDay && event.timePart(h.span).children(event.time),
      );

  const days = grid.days.map((day) => ({ ...day, eventButtons: day.events.map(eventButton) }));

  const tracks = days.map(({ eventButtons }) => {
    const lanes = eventLanes(eventButtons);

    return `minmax(calc(var(--fd-calendar-column-unit) + ${lanes} * var(--fd-time-grid-event-lane)), 1fr)`;
  });

  const showAllDay =
    grid.allDayEvents.length > 0 || days.some(({ overflow }) => overflow !== undefined);

  return grid.root(h.section.class("fd-time-grid")).children(
    grid.scrollToNow(h.button).children(grid.scrollToNowLabel),
    grid.frame(h.div).children(
      grid
        .schedule(h.div)
        .style({ "--fd-calendar-columns": tracks.join(" ") })
        .children(
          grid.dayBand(h.div).children(
            grid
              .dayHeaders(h.div)
              .children(
                days.map(({ day, header, label }) => header(h.button.key(day)).children(label)),
              ),
            showAllDay &&
              grid.allDayStrip(h.div).children(
                grid.allDayLabelPart(h.span).children(grid.allDayLabel),
                grid.allDayEvents.map(eventButton),
                days.map(({ day, overflow }) =>
                  overflow?.button(h.button.key(day)).children(overflow.label),
                ),
              ),
          ),
          grid.scroller(h.div).children(
            grid.timeline(h.div).children(
              grid
                .timeAxis(h.div)
                .children(
                  grid.hours.map(({ hour, label, labelPart }) =>
                    labelPart(h.span.key(String(hour))).children(label),
                  ),
                ),
              days.map(({ day, column, slots, eventButtons, nowLine }) =>
                column(h.div.key(day)).children(
                  slots.map(({ key, button }) => button(h.button.key(key))),
                  eventButtons,
                  nowLine?.(h.div),
                ),
              ),
            ),
          ),
        ),
    ),
  );
}

/**
 * Render one to seven consecutive Gregorian dates in the display time zone.
 * Supply resolved occurrences and selection through `props`, then handle native
 * day, slot, occurrence, overflow and optional week paging events through `onEmit`.
 * Slots report UTC instants. Occurrence presses identify the displayed day,
 * calendar and occurrence. See `TimeGridEvents` for the event payloads.
 *
 * Inherits the Orchard colour scheme and density. Set `--fd-time-grid-height`
 * on a containing element to size the panel. Narrow panels scroll horizontally
 * when the date columns need more space for their controls.
 */
export function TimeGrid<M>(h: Html.H<M>, options: TimeGridOptions<M>) {
  return CalendarTimeGrid(h, { ...options, view: (grid) => timeGridView(h, grid) });
}
