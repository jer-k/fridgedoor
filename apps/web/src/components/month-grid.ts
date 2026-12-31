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

const control = [
  "cursor-pointer touch-manipulation focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus",
  "forced-colors:focus-visible:outline-system-highlight",
].join(" ");

const dayControl = [
  control,
  "grid w-full border-0 bg-transparent text-ink data-outside-month:text-muted disabled:cursor-default",
  "forced-colors:data-selected:border-2 forced-colors:data-selected:border-system-highlight",
].join(" ");

const eventControl = [
  control,
  "min-w-target text-start text-ink data-selected:inset-ring-2 data-selected:inset-ring-accent",
  "data-selected:focus-visible:inset-ring-5 data-selected:focus-visible:inset-ring-on-accent",
].join(" ");

const overflowControl = `${control} w-full overflow-hidden rounded-control border-0 bg-transparent text-accent whitespace-normal`;

const keyLabel = "col-start-1 row-start-1 data-inactive:invisible";

export const MonthGridProps = Schema.Struct({
  ...CalendarMonthGridProps.fields,
  density: Schema.optionalKey(Schema.Literals(["standard", "wall"])),
});

export type MonthGridProps = typeof MonthGridProps.Type;

export const MonthGridEvents = CalendarMonthGridEvents;

export type MonthGridEvents = typeof MonthGridEvents.Type;

export { calendarOccurrenceId } from "@fridgedoor/calendar/ui/month";

type MonthGridOptions<M> = View.Child.Options<MonthGridProps, MonthGridEvents, M> & {
  readonly dayFocus?: {
    readonly day: string;
    readonly ref: Renderer.Ref<HTMLButtonElement>;
  };
  readonly detailTriggerId?: (day: string, occurrenceId: string) => string;
  readonly responsiveSchedule?: boolean;
  readonly loadingEvents?: boolean;
  readonly progress?:
    | ReadonlyMap<string, { readonly done: number; readonly total: number }>
    | "loading"
    | "failed"
    | undefined;
};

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

  const header = (week = false) =>
    h.div.class("min-w-0 truncate bg-canvas text-center text-muted").style({
      fontSize: "0.875em",
      fontWeight: "650",
      padding: "0.55em 0.15em",
      boxShadow: week ? "inset 0 1px var(--fd-orchard-line)" : undefined,
    });

  const grid = CalendarMonthGrid(h, {
    key,
    props: calendar,
    onEmit,
    onFailure,
    view: (monthGrid) =>
      monthGrid
        .root(
          h.div
            .class(
              "fd-month-grid w-full min-w-0 gap-y-0 overflow-auto data-responsive-schedule:overflow-visible scroll-auto rounded-card bg-surface p-0 font-sans text-ink",
            )
            .style({
              "--fd-calendar-min-target-size": "var(--fd-orchard-target-size)",
              colorScheme: "var(--fd-orchard-color-scheme, light dark)",
              fontSize: "var(--fd-orchard-text-size)",
              lineHeight: "1.35",
            }),
        )
        .attrs({
          "data-density": density,
          "data-responsive-schedule": responsiveSchedule ? "" : undefined,
        })
        .children(
          monthGrid.header(h.div).children(
            monthGrid.weekNumberHeader?.(header(true)).children(monthGrid.weekLabel),
            monthGrid.weekdays.map(({ weekdayHeader, label }) =>
              weekdayHeader(header()).children(label),
            ),
          ),
          monthGrid.weeks.map(({ key, weekRow, weekNumber, days }) =>
            weekRow(h.div.key(key)).children(
              weekNumber?.part(header(true)).children(weekNumber.label),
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

                  return dayCell(
                    h.div
                      .key(day)
                      .class(
                        "not-data-selected:data-weekend:bg-canvas not-data-selected:data-outside-month:bg-canvas data-selected:bg-tint",
                      )
                      .style({
                        boxShadow:
                          calendar.direction === "rtl"
                            ? "inset -1px 1px var(--fd-orchard-line)"
                            : "inset 1px 1px var(--fd-orchard-line)",
                      }),
                  ).children(
                    dayNumber(
                      (dayFocus?.day === day ? h.button.ref(dayFocus.ref) : h.button).class(
                        dayControl,
                      ),
                    )
                      .style({
                        font: "inherit",
                        fontWeight: "650",
                        fontVariantNumeric: "tabular-nums",
                      })
                      .attr(
                        "data-completion-action",
                        progress !== undefined ? "day:" + day : undefined,
                      )
                      .attr("aria-description", description)
                      .children(
                        responsiveSchedule &&
                          h.span
                            .class("fd-month-grid-date-weekday text-muted")
                            .style({ fontSize: "0.75em" })
                            .attr("aria-hidden", "true")
                            .children(weekday),
                        h.span.class("fd-month-grid-date grid place-items-center").children(label),
                        responsiveSchedule &&
                          (eventCount !== undefined || progress !== undefined) &&
                          h.span
                            .class(
                              "fd-month-grid-date-count min-w-[1.5em] bg-accent-surface text-accent",
                            )
                            .style({
                              fontSize: "0.75em",
                              lineHeight: "1.2",
                              padding: "0.05em 0.3em",
                              borderRadius: "1em",
                            })
                            .attr("aria-hidden", "true")
                            .children(eventCount),
                        progress !== undefined &&
                          h.span
                            .class(
                              "fd-month-grid-progress min-w-0 max-w-full text-accent proportional-nums wrap-anywhere",
                            )
                            .style({
                              paddingBlock: "0.15em",
                              fontSize: "0.8125em",
                              fontWeight: "700",
                              lineHeight: "1.2",
                            })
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
                        event(h.button.key(eventKey).class(eventControl))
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
                                    h.span
                                      .class("text-muted tabular-nums")
                                      .style({ fontSize: "0.9em" })
                                      .children(startTime),
                                  h.span
                                    .class(
                                      continuesAfter
                                        ? "block max-w-[calc(100%-1.25em)] truncate"
                                        : "block max-w-full truncate",
                                    )
                                    .children(
                                      continuesBefore &&
                                        h.span
                                          .class(
                                            "fd-month-grid-event-start rtl:inline-block rtl:-scale-x-100",
                                          )
                                          .attr("aria-hidden", "true")
                                          .children("← "),
                                      title,
                                    ),
                                  continuesAfter &&
                                    h.span
                                      .class(
                                        "fd-month-grid-event-end absolute end-[0.45em] rtl:-scale-x-100",
                                      )
                                      .attr("aria-hidden", "true")
                                      .children("→"),
                                ]
                              : title,
                          ),
                    ),
                    overflow
                      ?.trigger(h.button.class(overflowControl))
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
        .class("@container/fd-month")
        .style({ fontSize: "var(--fd-orchard-text-size)" })
        .attrs({ "data-density": density })
        .children(
          progress !== undefined
            ? h.div
                .class("flex flex-wrap items-center text-accent")
                .style({
                  gap: "0.25em 0.75em",
                  padding: "0.45em 0.75em",
                  fontSize: "0.875em",
                  fontWeight: "650",
                })
                .children(
                  h.span
                    .class("fd-month-grid-event-key")
                    .attr("role", "status")
                    .attr("data-loading", loadingEvents ? "" : undefined)
                    .children(
                      h.span
                        .class(keyLabel)
                        .attr(
                          "data-inactive",
                          calendar.showEventCounts && calendar.occurrences.length > 0
                            ? undefined
                            : "",
                        )
                        .children("Events per day"),
                      h.span
                        .class(keyLabel)
                        .attr("data-inactive", loadingEvents ? undefined : "")
                        .children("Loading events…"),
                    ),
                  h.span
                    .class("grid")
                    .attr("role", "status")
                    .children(
                      h.span
                        .class(keyLabel)
                        .attr("data-inactive", counts === undefined ? "" : undefined)
                        .children("Chores done / total"),
                      h.span
                        .class(keyLabel)
                        .attr("data-inactive", progress !== "loading" ? "" : undefined)
                        .children("Loading chores…"),
                    ),
                )
            : calendar.showEventCounts &&
                calendar.occurrences.length > 0 &&
                h.p
                  .class("fd-month-grid-count-key m-0 text-muted")
                  .style({ padding: "0.45em 0.75em", fontSize: "0.875em" })
                  .children("Events per day"),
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

export const MonthGrid = MonthGridNoDeps;
