import {
  MonthGrid as CalendarMonthGrid,
  MonthGridEvents as CalendarMonthGridEvents,
  MonthGridProps as CalendarMonthGridProps,
} from "@fridgedoor/calendar/ui/month";
import { Schema } from "effect";
import type { Renderer, View } from "effect/ui";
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

export { calendarOccurrenceId } from "@fridgedoor/calendar/ui/month";

/** Optional controls for drawing the grid in a parent such as a pager. */
type MonthGridOptions<M> = View.Child.Options<MonthGridProps, MonthGridEvents, M> & {
  readonly dayFocus?: {
    readonly day: string;
    readonly ref: Renderer.Ref<HTMLButtonElement>;
  };
  /** Assign IDs to event buttons that open a dialog so the dialog can restore focus. */
  readonly detailTriggerId?: (day: string, occurrenceId: string) => string;
  readonly responsiveSchedule?: boolean;
  readonly loadingEvents?: boolean;
  /** Completed and scheduled chore slots, keyed by the local due date. */
  readonly progress?:
    | ReadonlyMap<string, { readonly done: number; readonly total: number }>
    | "loading"
    | "failed"
    | undefined;
};

/** Draw the Orchard grid with optional parent-owned date focus and event dialog triggers. */
export function renderMonthGrid<M>(
  h: Html.H<M>,
  {
    key,
    props,
    onEmit,
    onFailure,
    dayFocus,
    detailTriggerId,
    responsiveSchedule,
    loadingEvents,
    progress,
  }: MonthGridOptions<M>,
) {
  const { density, ...calendar } = props;

  const counts = progress === "failed" || progress === "loading" ? undefined : progress;

  const grid = CalendarMonthGrid(h, {
    key,
    props: calendar,
    onEmit,
    onFailure,
    view: (monthGrid) =>
      monthGrid
        .root(h.div.class("fd-month-grid"))
        .attrs({
          "data-density": density,
          "data-responsive-schedule": responsiveSchedule ? "" : undefined,
        })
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
              days.map(
                ({ day, dayCell, dayNumber, label, weekday, eventCount, events, overflow }) => {
                  const count = counts?.get(day);

                  const description =
                    counts === undefined
                      ? undefined
                      : [
                          calendar.showEventCounts && eventCount === undefined && "No events",
                          count === undefined
                            ? "No chores scheduled"
                            : count.done +
                              " of " +
                              count.total +
                              (count.total === 1 ? " chore done" : " chores done"),
                        ]
                          .filter(Boolean)
                          .join(". ");

                  return dayCell(h.div.key(day)).children(
                    dayNumber(dayFocus?.day === day ? h.button.ref(dayFocus.ref) : h.button)
                      .attr(
                        "data-completion-action",
                        progress !== undefined ? "day:" + day : undefined,
                      )
                      .attr("aria-description", description)
                      .children(
                        responsiveSchedule &&
                          h.span
                            .class("fd-month-grid-date-weekday")
                            .attr("aria-hidden", "true")
                            .children(weekday),
                        h.span.class("fd-month-grid-date").children(label),
                        responsiveSchedule &&
                          (eventCount !== undefined || progress !== undefined) &&
                          h.span
                            .class("fd-month-grid-date-count")
                            .attr("aria-hidden", "true")
                            .children(eventCount),
                        progress !== undefined &&
                          h.span
                            .class("fd-month-grid-progress")
                            .attr("aria-hidden", "true")
                            .children(
                              count === undefined
                                ? null
                                : [String(count.done), "/", h.wbr, String(count.total)],
                            ),
                      ),
                    events.map(
                      ({
                        key: eventKey,
                        event,
                        occurrenceId,
                        title,
                        startTime,
                        continuesBefore,
                        continuesAfter,
                      }) =>
                        event(h.button.key(eventKey))
                          .attrs({
                            id: detailTriggerId?.(day, occurrenceId),
                            "data-completion-action":
                              progress !== undefined
                                ? detailTriggerId?.(day, occurrenceId)
                                : undefined,
                            "aria-haspopup": detailTriggerId === undefined ? undefined : "dialog",
                          })
                          .children(
                            responsiveSchedule
                              ? [
                                  startTime &&
                                    h.span.class("fd-month-grid-event-time").children(startTime),
                                  h.span
                                    .class("fd-month-grid-event-title")
                                    .children(
                                      continuesBefore &&
                                        h.span.attr("aria-hidden", "true").children("← "),
                                      title,
                                    ),
                                  continuesAfter &&
                                    h.span
                                      .class("fd-month-grid-event-end")
                                      .attr("aria-hidden", "true")
                                      .children("→"),
                                ]
                              : title,
                          ),
                    ),
                    overflow
                      ?.trigger(h.button)
                      .attr(
                        "data-completion-action",
                        progress !== undefined ? "more:" + day : undefined,
                      )
                      .children(overflow.label),
                  );
                },
              ),
            ),
          ),
        ),
  });

  return responsiveSchedule
    ? h.div
        .class("fd-month-schedule")
        .attrs({ "data-density": density })
        .children(
          progress !== undefined
            ? h.div.class("fd-month-grid-key").children(
                h.span
                  .class("fd-month-grid-event-key")
                  .attr("role", "status")
                  .attr("data-loading", loadingEvents ? "" : undefined)
                  .children(
                    h.span
                      .attr(
                        "data-inactive",
                        calendar.showEventCounts && calendar.occurrences.length > 0
                          ? undefined
                          : "",
                      )
                      .children("Events per day"),
                    h.span
                      .attr("data-inactive", loadingEvents ? undefined : "")
                      .children("Loading events…"),
                  ),
                h.span
                  .class("fd-month-grid-chore-key")
                  .attr("role", "status")
                  .children(
                    h.span
                      .attr("data-inactive", counts === undefined ? "" : undefined)
                      .children("Chores done / total"),
                    h.span
                      .attr("data-inactive", progress !== "loading" ? "" : undefined)
                      .children("Loading chores…"),
                  ),
              )
            : calendar.showEventCounts &&
                calendar.occurrences.length > 0 &&
                h.p.class("fd-month-grid-count-key").children("Events per day"),
          grid,
        )
    : grid;
}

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
  view: (h) => renderMonthGrid(h, { props: h.props, onEmit: (event) => event }),
});

/** Orchard-styled calendar month grid. */
export const MonthGrid = MonthGridNoDeps;
