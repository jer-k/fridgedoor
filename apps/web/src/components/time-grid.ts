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

const focus =
  "focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus forced-colors:focus-visible:outline-system-highlight";

const control = [
  focus,
  "cursor-pointer focus-visible:z-1",
  "hover:bg-tint data-selected:border-accent data-selected:bg-tint forced-colors:data-selected:border-system-highlight",
].join(" ");

function timeGridView<M>(h: Html.H<M>, grid: GridParts, options: TimeGridOptions<M>) {
  const { focusRef, detailTriggerId, detailsFinalFocus } = options;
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

    const title = event
      .titlePart(h.span.class("font-semibold"))
      .attr("dir", "auto")
      .children(event.title);

    const time = event
      .timePart(h.span.class("min-inline-0 text-muted tabular-nums"))
      .attr("dir", "auto")
      .children(event.time);

    const start = h.span
      .class(
        "fd-time-grid-event-start overflow-hidden font-semibold whitespace-nowrap text-muted tabular-nums",
      )
      .attr("dir", "auto")
      .children(event.startTime);

    const interval = h.span
      .class(
        "relative mx-px box-border flex-none border-y border-control outline-accent -outline-offset-2 group-data-selected/event:outline-2 group-hover/event:outline-2 forced-colors:border-current forced-colors:outline-system-highlight",
      )
      .attrs({ "data-part": "event-interval", "aria-hidden": "true" })
      .children(
        h.span
          .class("flex")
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
      .button(
        opener(event.key, event.key).class(
          control,
          "group/event items-stretch gap-0 rounded-none text-start font-sans text-ink data-calendar-change-key:cursor-grab",
          timed
            ? "justify-start border-0 bg-transparent p-0"
            : "mx-px justify-center border-x-0 border-y border-control px-1.5 py-0.5",
        ),
      )
      .attrs({
        title: `${event.time}, ${event.title}`,
      })
      .children(timed ? interval : [title, !event.allDay && time]);

    return box === undefined
      ? button
      : box(h.div.key(event.key).class("@container/fd-time-grid-event-box")).children(
          button,
          event.resizeHandle?.(
            h.button
              .class(
                focus,
                "cursor-ns-resize place-items-center border border-transparent bg-transparent p-0 text-accent hover:bg-tint",
              )
              .attrs({
                "aria-haspopup": "dialog",
                id: detailTriggerId?.(`${event.key}:resize`),
                "data-final-focus":
                  finalFocusKey === `${event.key}:resize` ? detailsFinalFocus?.dialogId : undefined,
              }),
          ),
        );
  };

  const showAllDay =
    grid.allDayEvents.length > 0 || days.some(({ overflow }) => overflow !== undefined);

  const scrollToNow = grid
    .scrollToNow(
      h.button.class(
        control,
        "rounded-control border border-control bg-surface px-3 font-sans font-semibold text-accent",
        options.toolbarAction === undefined ? "mx-3 my-1.5" : "ms-auto",
      ),
    )
    .children(grid.scrollToNowLabel);

  const timeBand = "overscroll-x-auto scroll-auto touch-pan-y touch-pinch-zoom";
  const dateBand = "border-be border-line bg-canvas";
  const axisLabel = "px-0.5 text-center whitespace-normal";

  return grid
    .root(
      h.section.class(
        "fd-time-grid block-full max-inline-full rounded-card border-0 bg-surface p-0 text-ink",
      ),
    )
    .children(
      options.toolbarAction === undefined
        ? scrollToNow
        : h.div
            .class("flex flex-wrap items-center justify-between gap-1.5 p-1.5")
            .children(
              h.div.class("min-inline-0 max-inline-full").children(options.toolbarAction),
              scrollToNow,
            ),
      grid
        .previewStatus?.(
          h.div.class(
            "pointer-events-none absolute start-1 top-1 z-3 w-fit border border-accent bg-surface px-2 py-1.5 text-ink tabular-nums empty:border-0 empty:p-0",
          ),
        )
        .children(grid.previewLabel),
      grid
        .frame(h.div.class("overflow-clip overscroll-x-contain scroll-auto rounded-b-card"))
        .children(
          grid.schedule(h.div.class("inline-full")).children(
            grid.dayBand(h.div.class(timeBand)).children(
              grid
                .dayHeaders(h.div.class(dateBand))
                .children(
                  days.map(({ day, header, label }) =>
                    header(
                      dateButton(day, day).class(
                        control,
                        axisLabel,
                        "border border-transparent border-s-line bg-transparent text-ink font-serif font-heading data-today:bg-tint data-today:text-accent data-today:underline data-today:underline-offset-3",
                      ),
                    ).children(label),
                  ),
                ),
              showAllDay &&
                grid.allDayStrip(h.div.class(dateBand)).children(
                  grid
                    .allDayLabelPart(
                      h.span.class(
                        "self-center py-1 text-metadata font-semibold text-muted wrap-anywhere",
                        axisLabel,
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
                          control,
                          "overflow-hidden border border-transparent bg-transparent px-1 font-sans text-label font-semibold whitespace-normal text-accent",
                        ),
                      )
                      .children(overflow.label),
                  ),
                  grid.allDayPreview?.(h.div.class("border-2 border-accent")),
                ),
            ),
            grid.scroller(h.div.class(timeBand, focus, "focus-visible:z-1")).children(
              grid.timeline(h.div).children(
                grid
                  .timeAxis(h.div)
                  .children(
                    grid.hours.map(({ hour, label, labelPart }) =>
                      labelPart(
                        h.span
                          .key(String(hour))
                          .class(
                            "inset-x-0 overflow-hidden bg-surface py-1 text-metadata font-semibold text-muted text-ellipsis tabular-nums",
                            axisLabel,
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
                        .class("box-border border-s border-line shadow-none data-today:bg-tint")
                        .attr("data-with-points", options.points?.has(day) ? "" : undefined),
                    ).children(
                      laneMeasure?.(h.span),
                      slots.map(({ key, minutes, button }) =>
                        button(
                          dateButton(key, day, minutes).class(
                            control,
                            "inline-full border border-transparent border-bs-line border-e-0 bg-transparent p-0 before:content-none",
                          ),
                        ),
                      ),
                      nowLine?.(
                        h.div.class(
                          "bg-warning forced-colors:border-bs-2 forced-colors:border-system-highlight",
                        ),
                      ).children(
                        h.span.class(
                          "absolute top-1/2 -start-1 z-1 size-2 -translate-y-1/2 rounded-full bg-warning forced-colors:bg-system-highlight",
                        ),
                      ),
                      events.map((event) => eventButton(event)),
                      eventGroups.flatMap(({ key, label, button, intervals }) => [
                        ...intervals.map((interval) =>
                          interval.part(
                            h.span
                              .key(interval.key)
                              .class("mx-px border-y border-control forced-colors:border-current"),
                          ),
                        ),
                        button(
                          opener(key, key).class(
                            focus,
                            "@container/fd-time-grid-group group grid cursor-pointer place-items-center border border-transparent bg-transparent p-0.5 font-sans font-semibold text-accent focus-visible:z-1",
                          ),
                        ).children(
                          h.span
                            .class(
                              "inline-block box-border max-inline-full rounded-inner border border-control bg-surface whitespace-normal group-hover:bg-tint",
                            )
                            .children(label),
                        ),
                      ]),
                      Array.from(options.points?.get(day) ?? [], ([minute, label]) =>
                        h.span
                          .key("point-" + minute)
                          .class(
                            "fd-time-grid-point pointer-events-none absolute start-0 aspect-square -translate-y-1/2 rounded-full bg-accent focus:z-2 focus:outline-3 focus:outline-offset-2 focus:outline-focus forced-colors:bg-system-highlight",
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
 * Fills its container inside Calendar Pager. The hours scroll vertically.
 * Overlapping events share a button when individual targets cannot fit.
 */
export function TimeGrid<M>(h: Html.H<M>, options: TimeGridOptions<M>) {
  return CalendarTimeGrid(h, {
    ...options,
    props: {
      scrollToCurrentDay: true,
      fitTimedEvents: true,
      editableOccurrenceIds: [],
      ...options.props,
    },
    view: (grid) => timeGridView(h, grid, options),
  });
}
