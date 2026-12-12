import {
  TimeGrid as CalendarTimeGrid,
  type TimeGridEvents,
  type TimeGridProps,
} from "@fridgedoor/calendar/ui/time-grid";
import type { Component, Renderer, View } from "effect/ui";
import type { Html } from "effect/ui/html";
import "@fridgedoor/calendar/ui/base.css";
import "./time-grid.css";

export {
  calendarOccurrenceId,
  TimeGridEvents,
  TimeGridProps,
} from "@fridgedoor/calendar/ui/time-grid";

/** Inputs and event handlers for a controlled calendar. Give sibling grids distinct stable keys. */
export type TimeGridOptions<M> = View.Child.Options<
  TimeGridProps,
  typeof TimeGridEvents.Type,
  M
> & {
  /** Fit all dates inside a swipe pager and show the slots as schedule controls. */
  readonly pagedSchedule?: boolean;
  /** Attach a ref to each date header or slot for focus after the owning pager moves. */
  readonly focusRef?: (day: string, minutes?: number) => Renderer.Ref<HTMLButtonElement>;
  /** Assign stable dialog opener IDs to day, overflow, slot and occurrence buttons. */
  readonly detailTriggerId?: (key: string) => string;
};

type GridParts = Component.Headless.Parts<typeof CalendarTimeGrid>;

function timeGridView<M>(h: Html.H<M>, grid: GridParts, options: TimeGridOptions<M>) {
  const { pagedSchedule, focusRef, detailTriggerId } = options;
  const openers = new Set<string>();

  const opener = (key: string, target: string) => {
    const duplicate = openers.has(target);
    openers.add(target);

    return h.button.key(key).attrs({
      id: duplicate ? undefined : detailTriggerId?.(target),
      "aria-haspopup": detailTriggerId === undefined ? undefined : "dialog",
    });
  };

  const dateButton = (key: string, day: string, minutes?: number) => {
    const button = opener(key, JSON.stringify(minutes === undefined ? [day] : [day, minutes]));

    return focusRef === undefined ? button : button.ref(focusRef(day, minutes));
  };

  const eventButton = (event: GridParts["allDayEvents"][number]) =>
    event
      .button(opener(event.key, `event/${event.occurrenceId}`))
      .children(
        event.titlePart(h.span).attr("dir", "auto").children(event.title),
        !event.allDay && event.timePart(h.span).children(event.time),
      );

  const { days } = grid;

  const tracks = days.map(
    ({ eventColumnCount }) =>
      `minmax(calc(var(--fd-calendar-column-unit) + ${Math.max(1, eventColumnCount)} * var(--fd-time-grid-event-lane)), 1fr)`,
  );

  const showAllDay =
    grid.allDayEvents.length > 0 || days.some(({ overflow }) => overflow !== undefined);

  return grid
    .root(h.section.class("fd-time-grid", pagedSchedule && "fd-time-grid--paged"))
    .children(
      grid.scrollToNow(h.button).children(grid.scrollToNowLabel),
      grid.frame(h.div).children(
        grid
          .schedule(h.div)
          .style(pagedSchedule ? {} : { "--fd-calendar-columns": tracks.join(" ") })
          .children(
            grid.dayBand(h.div).children(
              grid
                .dayHeaders(h.div)
                .children(
                  days.map(({ day, header, label }) =>
                    header(dateButton(day, day)).children(label),
                  ),
                ),
              showAllDay &&
                grid.allDayStrip(h.div).children(
                  grid.allDayLabelPart(h.span).children(grid.allDayLabel),
                  grid.allDayEvents.map(eventButton),
                  days.map(({ day, overflow }) =>
                    overflow
                      ?.button(opener(day, JSON.stringify([day, "overflow"])))
                      .children(overflow.label),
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
                days.map(({ day, column, slots, events, nowLine }) =>
                  column(h.div.key(day)).children(
                    slots.map(({ key, minutes, button }) => button(dateButton(key, day, minutes))),
                    events.map(eventButton),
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
 * when the date columns need more space for their controls. The grid reveals
 * today's column on mount and when scrolling to now by default.
 */
export function TimeGrid<M>(h: Html.H<M>, options: TimeGridOptions<M>) {
  return CalendarTimeGrid(h, {
    ...options,
    props: { scrollToCurrentDay: true, ...options.props },
    view: (grid) => timeGridView(h, grid, options),
  });
}
