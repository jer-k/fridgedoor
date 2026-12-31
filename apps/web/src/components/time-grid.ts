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
  TimeGridChange,
  TimeGridChangeRequest,
  TimeGridEvents,
  TimeGridProps,
  timeGridOccurrenceKey,
} from "@fridgedoor/calendar/ui/time-grid";

export type TimeGridOptions<M> = View.Child.Options<
  TimeGridProps,
  typeof TimeGridEvents.Type,
  M
> & {
  readonly pagedSchedule?: boolean;
  readonly toolbarAction?: View.Content<M> | undefined;
  readonly points?: ReadonlyMap<string, ReadonlyMap<number, string>> | undefined;
  readonly focusRef?: (day: string, minutes?: number) => Renderer.Ref<HTMLButtonElement>;
  readonly detailsFinalFocus?: {
    readonly day: string;
    readonly key: string;
    readonly dialogId: string;
    readonly handle?: boolean;
  };
  readonly detailTriggerId?: (key: string) => string;
};

type GridParts = Component.Headless.Parts<typeof CalendarTimeGrid>;

type GridEvent = GridParts["allDayEvents"][number] | GridParts["days"][number]["events"][number];

function renderedEventBox(event: GridEvent) {
  return "short" in event && event.short ? undefined : event.eventBox;
}

function timeGridView<M>(h: Html.H<M>, grid: GridParts, options: TimeGridOptions<M>) {
  const { pagedSchedule, focusRef, detailTriggerId, detailsFinalFocus } = options;
  const { days } = grid;

  const finalFocusDay = days.find(({ day }) => day === detailsFinalFocus?.day);

  const finalFocusKey = (() => {
    if (detailsFinalFocus === undefined || finalFocusDay === undefined) return undefined;

    const { day, events, eventGroups } = finalFocusDay;
    const { key } = detailsFinalFocus;

    const event = events.find((item) => item.key === key);

    if (event)
      return detailsFinalFocus.handle && renderedEventBox(event) && event.resizeHandle
        ? key + ":resize"
        : key;

    if (grid.allDayEvents.some((item) => item.key === key)) return key;

    return (
      eventGroups.find(
        (group) => group.key === key || group.intervals.some((item) => item.key === key),
      )?.key ?? JSON.stringify([day])
    );
  })();

  const opener = (key: string, target: string) =>
    h.button.key(key).attrs({
      id: detailTriggerId?.(target),
      "aria-haspopup": detailTriggerId === undefined ? undefined : "dialog",
      "data-final-focus": target === finalFocusKey ? detailsFinalFocus?.dialogId : undefined,
    });

  const dateButton = (key: string, day: string, minutes?: number) => {
    const button = opener(key, JSON.stringify(minutes === undefined ? [day] : [day, minutes]));

    return focusRef === undefined ? button : button.ref(focusRef(day, minutes));
  };

  const eventButton = (event: GridEvent) => {
    const timed = "short" in event;
    const box = renderedEventBox(event);

    const title = event.titlePart(h.span).attr("dir", "auto").children(event.title);

    const time = event
      .timePart(h.span.class("min-inline-0 text-muted tabular-nums"))
      .attr("dir", "auto")
      .children(event.time);

    const start = h.span
      .class("fd-time-grid-event-start overflow-hidden whitespace-nowrap text-muted tabular-nums")
      .attr("dir", "auto")
      .children(event.startTime);

    const interval = h.span
      .class("relative flex-none")
      .attrs({ "data-part": "event-interval", "aria-hidden": "true" })
      .children(
        h.span
          .attr("data-part", "event-label")
          .children(
            title,
            h.span
              .class("min-inline-0")
              .attr("data-part", "event-label-time")
              .children(start, time),
          ),
      );

    const button = event
      .button(opener(event.key, event.key))
      .attrs({
        title: `${event.time}, ${event.title}`,
      })
      .children(timed ? interval : [title, !event.allDay && time]);

    return box === undefined
      ? button
      : box(h.div.key(event.key)).children(
          button,
          event.resizeHandle?.(
            h.button.class("cursor-ns-resize place-items-center p-0 text-accent").attrs({
              "aria-haspopup": "dialog",
              id: detailTriggerId?.(`${event.key}:resize`),
              "data-final-focus":
                finalFocusKey === `${event.key}:resize` ? detailsFinalFocus?.dialogId : undefined,
            }),
          ),
        );
  };

  const tracks = days.map(
    ({ eventColumnCount }) =>
      `minmax(calc(var(--fd-calendar-column-unit) + ${Math.max(1, eventColumnCount)} * var(--fd-time-grid-event-lane)), 1fr)`,
  );

  const showAllDay =
    grid.allDayEvents.length > 0 || days.some(({ overflow }) => overflow !== undefined);

  const scrollToNow = grid
    .scrollToNow(h.button.class("rounded-control text-accent"))
    .children(grid.scrollToNowLabel);

  const timeBand = "overscroll-x-auto scroll-auto";
  const dateBand = "border-be border-line bg-canvas";
  const pagedLabel = pagedSchedule && "text-center whitespace-normal";

  return grid
    .root(
      h.section.class(
        "fd-time-grid max-inline-full border-line rounded-card bg-surface p-0 text-ink",
        pagedSchedule ? "fd-time-grid--paged block-full border-0" : "border",
      ),
    )
    .children(
      options.toolbarAction === undefined
        ? scrollToNow
        : h.div
            .class("fd-time-grid-tools flex flex-wrap items-center justify-between")
            .children(
              h.div
                .class("fd-time-grid-extra min-inline-0 max-inline-full")
                .children(options.toolbarAction),
              scrollToNow,
            ),
      grid
        .previewStatus?.(
          h.div.class(
            "pointer-events-none absolute z-3 w-fit border border-accent bg-surface text-ink tabular-nums empty:border-0",
          ),
        )
        .children(grid.previewLabel),
      grid
        .frame(
          h.div.class(
            "scroll-auto",
            pagedSchedule ? "overflow-clip" : "overflow-x-auto overflow-y-hidden",
          ),
        )
        .children(
          grid
            .schedule(h.div.class("min-inline-full", pagedSchedule ? "inline-full" : "inline-min"))
            .style(pagedSchedule ? {} : { "--fd-calendar-columns": tracks.join(" ") })
            .children(
              grid.dayBand(h.div.class(timeBand, !pagedSchedule && "touch-auto")).children(
                grid
                  .dayHeaders(h.div.class(dateBand))
                  .children(
                    days.map(({ day, header, label }) =>
                      header(dateButton(day, day).class("font-serif", pagedLabel)).children(label),
                    ),
                  ),
                showAllDay &&
                  grid.allDayStrip(h.div.class(dateBand)).children(
                    grid
                      .allDayLabelPart(
                        h.span.class(
                          "self-center font-semibold text-muted wrap-anywhere",
                          pagedLabel,
                        ),
                      )
                      .children(grid.allDayLabel),
                    grid.changeEnabled &&
                      days.map(({ day, allDayCell }) => allDayCell(h.div.key(day))),
                    grid.allDayEvents.map((event) => eventButton(event)),
                    days.map(({ day, overflow }) =>
                      overflow
                        ?.button(
                          opener(day, JSON.stringify([day, "overflow"])).class(
                            "overflow-hidden whitespace-normal text-accent",
                          ),
                        )
                        .children(overflow.label),
                    ),
                    grid.allDayPreview?.(h.div.class("border-2 border-accent")),
                  ),
              ),
              grid.scroller(h.div.class(timeBand, !pagedSchedule && "touch-auto")).children(
                grid.timeline(h.div).children(
                  grid
                    .timeAxis(h.div)
                    .children(
                      grid.hours.map(({ hour, label, labelPart }) =>
                        labelPart(
                          h.span
                            .key(String(hour))
                            .class(
                              "overflow-hidden bg-surface font-semibold text-muted text-ellipsis tabular-nums",
                              pagedLabel,
                            ),
                        ).children(label),
                      ),
                    ),
                  days.map(
                    ({
                      day,
                      column,
                      slots,
                      events,
                      eventGroups,
                      laneMeasure,
                      nowLine,
                      changeMarker,
                    }) =>
                      column(
                        h.div
                          .key(day)
                          .class("box-border border-s border-line shadow-none")
                          .attr("data-with-points", options.points?.has(day) ? "" : undefined),
                      ).children(
                        laneMeasure?.(h.span),
                        slots.map(({ key, minutes, button }) =>
                          button(
                            dateButton(key, day, minutes).class(
                              "p-0",
                              pagedSchedule && "inline-full border-e-0",
                            ),
                          ),
                        ),
                        events.map((event) => eventButton(event)),
                        eventGroups.flatMap(({ key, label, button, intervals }) => [
                          ...intervals.map((interval) => interval.part(h.span.key(interval.key))),
                          button(opener(key, key).class("place-items-center text-accent")).children(
                            h.span
                              .class(
                                "inline-block box-border max-inline-full border border-control whitespace-normal",
                              )
                              .children(label),
                          ),
                        ]),
                        Array.from(options.points?.get(day) ?? [], ([minute, label]) =>
                          h.span
                            .key("point-" + minute)
                            .class(
                              "fd-time-grid-point pointer-events-none absolute start-0 aspect-square rounded-full",
                            )
                            .attrs({
                              role: "img",
                              tabindex: "-1",
                              "aria-label": label,
                              "data-point-day": day,
                              "data-point-minute": String(minute),
                            })
                            .style({ "--fd-point-minute": String(minute) }),
                        ),
                        nowLine?.(h.div.class("bg-warning")),
                        changeMarker?.(h.div.class("border-bs-2 border-accent")),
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
    props: {
      scrollToCurrentDay: true,
      ...(options.pagedSchedule && { fitTimedEvents: true, editableOccurrenceIds: [] }),
      ...options.props,
    },
    view: (grid) => timeGridView(h, grid, options),
  });
}
