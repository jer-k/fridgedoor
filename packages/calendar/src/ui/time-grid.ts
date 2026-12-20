import { Mount } from "effect/ui";
import { localDay, slotResolver } from "../layout-dates.ts";
import { nowPosition } from "../layout.ts";
import type { DayColumn, LayoutItem } from "../layout.ts";
import { dayKey, identity, occurrenceKey } from "./agenda-state.ts";
import {
  TimeGridAxisRef,
  TimeGridColumnRef,
  TimeGridDef,
  TimeGridFrameRef,
  TimeGridMessage,
  TimeGridScrollerRef,
  TimeGridTargetRef,
  changeSource,
  currentDraft,
  gridOf,
  isNavigationKey,
  slotKey,
  timeGridOccurrenceKey,
  timeGridBehavior,
} from "./time-grid-state.ts";
import { TrackTimeGridPointer } from "./time-grid-pointer.ts";
import { TimeGridChange } from "./time-grid-change.ts";
import { ObserveTimeGridColumn } from "./time-grid-fit.ts";

export { TimeGridChange, TimeGridChangeRequest } from "./time-grid-change.ts";

export {
  TimeGridEvents,
  TimeGridMessage,
  TimeGridModel,
  TimeGridProps,
  timeGridOccurrenceKey,
} from "./time-grid-state.ts";

export { identity as calendarOccurrenceId } from "./agenda-state.ts";

const flag = (condition: boolean) => (condition ? "" : undefined);

function timedStyle(item: DayColumn) {
  return {
    "--fd-calendar-minute": String(item.top),
    "--fd-calendar-duration": String(item.height),
    "--fd-calendar-event-left": String(item.column / item.columnCount),
    "--fd-calendar-event-width": String(item.columnSpan / item.columnCount),
    "--fd-calendar-interval-duration": String(item.intervalHeight),
  };
}

function eventTime(
  item: LayoutItem,
  time: Intl.DateTimeFormat,
  withOffset: Intl.DateTimeFormat,
  allDay: string,
) {
  const { occurrence } = item;

  if (!("startInstant" in occurrence)) return allDay;

  const start = Date.parse(occurrence.startInstant);
  const end = Date.parse(occurrence.endInstant);

  if (start === end) return time.format(start);

  const offset = (instant: number) =>
    withOffset.formatToParts(instant).find(({ type }) => type === "timeZoneName")?.value;

  const formatter = offset(start) === offset(end) ? time : withOffset;

  return `${formatter.format(start)} – ${formatter.format(end)}`;
}

/**
 * Headless time grid. For editing, render the all-day cells, event boxes and resize handles
 * alongside the event buttons, and display the change markers and live preview status.
 */
export const TimeGridNoDeps = TimeGridDef.make({
  ...timeGridBehavior,
  parts: (p, model) => {
    const { props } = p;
    const { days, step, strip } = gridOf(props, model.dayLaneFits);
    const { zone, locale, labels } = props;
    const interactive = props.editableOccurrenceIds !== undefined;

    const sources = Object.fromEntries(
      interactive
        ? [...strip, ...days.flatMap(({ events }) => events)].flatMap(({ key, item, target }) => {
            const source = changeSource(props, item, target);

            return source === undefined ? [] : [[key, source] as const];
          })
        : [],
    );

    const draft = currentDraft(props, model.draft);
    const today = model.now === null ? "" : localDay(model.now, zone);
    const now = model.now === null ? undefined : nowPosition(model.now, today, zone);
    const todaySlot = today === "" ? undefined : slotResolver(today, zone);

    const colours = new Map(
      props.occurrences.map(({ occurrence, colour }) => [identity(occurrence), colour]),
    );

    const selectedSlot =
      props.selectedSlot && slotKey(props.selectedSlot.day, props.selectedSlot.minutes);

    const selectedEvent = props.selectedOccurrence && occurrenceKey(props.selectedOccurrence);

    const tabStop = days.some(({ targets }) => targets.some(({ key }) => key === model.tabStop))
      ? model.tabStop
      : dayKey(days[0]?.day ?? "");

    const fullDate = new Intl.DateTimeFormat(locale, {
      calendar: "gregory",
      timeZone: "UTC",
      dateStyle: "full",
    });

    const shortDate = new Intl.DateTimeFormat(locale, {
      calendar: "gregory",
      timeZone: "UTC",
      weekday: "short",
      day: "numeric",
    });

    const wallTime = new Intl.DateTimeFormat(locale, { timeZone: "UTC", timeStyle: "short" });
    const eventClock = new Intl.DateTimeFormat(locale, { timeZone: zone, timeStyle: "short" });

    const withOffset = new Intl.DateTimeFormat(locale, {
      timeZone: zone,
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "shortOffset",
    });

    const change = draft?.change;

    const previewLabel =
      change &&
      (() => {
        const date = fullDate.format(Date.parse(change.day));

        if (TimeGridChange.is("MoveAllDay")(change))
          return `${labels?.moveTo ?? "Move to"} ${date}`;

        const clock = (
          Number.isInteger(change.minutes)
            ? wallTime
            : new Intl.DateTimeFormat(locale, { timeZone: "UTC", timeStyle: "medium" })
        ).format(change.minutes * 60_000);

        const caption = TimeGridChange.is("ResizeTimed")(change)
          ? (labels?.endAt ?? "End at")
          : (labels?.moveTo ?? "Move to");

        return `${caption} ${clock}, ${change.minutes === 1440 ? fullDate.format(Date.parse(change.day) + 86_400_000) : date}`;
      })();

    const marker = (style: Record<string, string>) =>
      p.part("div", (b) =>
        b.attrs({ "data-part": "change-marker", "aria-hidden": "true" }).style(style),
      );

    const targetPart = (
      key: string,
      pressed: typeof TimeGridMessage.Type,
      attrs: Record<string, string | undefined>,
      style: Record<string, string> = {},
    ) =>
      p.part("button", (b) =>
        b
          .attrs({ type: "button", tabindex: key === tabStop ? "0" : "-1", ...attrs })
          .style(style)
          .ref(TimeGridTargetRef.at(key))
          .on("focus", TimeGridMessage.FocusedTarget({ key }))
          .on("click", pressed)
          .on(
            "keydown",
            ({ key: move, alt, ctrl, meta, shift }) =>
              !alt &&
              !ctrl &&
              !meta &&
              !shift &&
              isNavigationKey(move) &&
              ((props.view === "week" && props.pageNavigation === true) ||
                (move !== "PageUp" && move !== "PageDown"))
                ? TimeGridMessage.PressedKey({ key, move })
                : undefined,
            { preventDefault: true },
          ),
      );

    const eventPart = (
      {
        item,
        key,
        target,
      }: { item: LayoutItem; key: string; target: Parameters<typeof timeGridOccurrenceKey>[0] },
      style: Record<string, string>,
    ) => {
      const { occurrence } = item;
      const colour = colours.get(identity(occurrence));
      const time = eventTime(item, eventClock, withOffset, labels?.allDay ?? "All day");
      const title = occurrence.event.title?.trim() || "Untitled event";
      const selected = selectedEvent === occurrenceKey(target);
      const source = sources[key];
      const timedTarget = props.fitTimedEvents === true && !item.allDay ? key : undefined;

      const past =
        "endInstant" in occurrence
          ? model.now !== null && Date.parse(occurrence.endInstant) <= model.now
          : occurrence.end.value <= today;

      if (colour !== undefined) style["--fd-calendar-event-color"] = colour;

      return {
        key,
        occurrenceId: identity(occurrence),
        title,
        time,
        startTime:
          "startInstant" in occurrence
            ? eventClock.format(Date.parse(occurrence.startInstant))
            : undefined,
        allDay: item.allDay,
        eventBox:
          source?.resize === undefined
            ? undefined
            : p.part("div", (b) =>
                b.attrs({ "data-part": "event-box", "data-selected": flag(selected) }).style(style),
              ),
        resizeHandle:
          source?.resize === undefined
            ? undefined
            : p.part("button", (b) =>
                b
                  .attrs({
                    "data-part": "resize-handle",
                    "data-calendar-change-key": key,
                    "data-calendar-timed-target": timedTarget,
                    "aria-label": `${labels?.resize ?? "Resize"} ${title}`,
                    type: "button",
                  })
                  .on("focus", () =>
                    timedTarget === undefined ? undefined : TimeGridMessage.FocusedTarget({ key }),
                  )
                  .on("click", TimeGridMessage.PressedResize(target)),
              ),
        button: targetPart(
          key,
          TimeGridMessage.PressedOccurrence(target),
          {
            "data-part": "event",
            "data-calendar-occurrence": identity(occurrence),
            "data-calendar-timed-target": timedTarget,
            "data-calendar-change-key": source?.move === undefined ? undefined : key,
            "data-calendar-density-day": interactive ? target.day : undefined,
            "data-all-day": flag(item.allDay),
            "data-continues-before": flag(item.continuesBefore),
            "data-continues-after": flag(item.continuesAfter),
            "data-past": flag(past),
            "data-today": flag(target.day === today),
            "data-selected": flag(selected),
            "aria-pressed": selected ? "true" : "false",
            "aria-label": `${time}, ${title}`,
          },
          style,
        ),
        timePart: p.part((b) => b.attr("data-part", "event-time")),
        titlePart: p.part((b) => b.attr("data-part", "event-title")),
      };
    };

    const columns = `repeat(${days.length}, minmax(0, 1fr))`;
    const allDayRows = Math.max(1, ...strip.map(({ item }) => item.lane + 1));

    return {
      root: p.part(["div", "section", "article"], (b) => {
        const root = b
          .attrs({
            "data-calendar-root": "",
            "data-view": props.view,
            "data-part": "root",
            "data-calendar-change-enabled": flag(interactive),
            "aria-label":
              labels?.grid ?? (props.view === "week" ? "Week calendar" : "Day calendar"),
          })
          .style({
            "--fd-calendar-columns": columns,
            "--fd-calendar-slot-minutes": String(step),
          });

        return interactive
          ? root.onMount(
              TrackTimeGridPointer({ sources }).pipe(
                Mount.map((result) => TimeGridMessage.TrackedPointer({ result })),
              ),
            )
          : root;
      }),
      changeEnabled: interactive,
      previewLabel,
      previewStatus: interactive
        ? p.part("div", (b) => b.attrs({ "data-part": "change-status", role: "status" }))
        : undefined,
      allDayPreview:
        change?._tag === "MoveAllDay" && days.some(({ day }) => day === change.day)
          ? marker({ gridColumn: String(days.findIndex(({ day }) => day === change.day) + 2) })
          : undefined,
      scroller: p.part("div", (b) =>
        b
          .attrs({
            "data-part": "scroller",
            role: "region",
            "aria-label": labels?.scroll ?? "Calendar schedule",
            tabindex: "0",
          })
          .ref(TimeGridScrollerRef),
      ),
      frame: p.part("div", (b) => {
        const frame = b.attr("data-part", "frame");

        return props.scrollToCurrentDay === true ? frame.ref(TimeGridFrameRef) : frame;
      }),
      schedule: p.part((b) => b.attr("data-part", "schedule")),
      dayBand: p.part((b) => b.attr("data-part", "day-band")),
      dayHeaders: p.part((b) => b.attr("data-part", "day-headers")),
      slotMinutes: step,
      allDayStrip: p.part((b) =>
        b.attrs({
          "data-part": "all-day-strip",
          "data-calendar-start-day": props.startDay,
          role: "group",
          "aria-label": labels?.allDay ?? "All day",
        }),
      ),
      allDayLabel: labels?.allDay ?? "All day",
      allDayLabelPart: p.part((b) =>
        b.attrs({ "data-part": "all-day-label", "aria-hidden": "true" }),
      ),
      allDayEvents: strip.map((bar) =>
        eventPart(bar, {
          gridColumn: `${bar.item.column + 2} / span ${bar.item.columnSpan}`,
          gridRow: String(bar.item.lane + 1),
        }),
      ),
      timeline: p.part((b) => b.attr("data-part", "timeline")),
      timeAxis: p.part("div", (b) =>
        b
          .attrs({
            "data-part": "time-axis",
            "aria-hidden": "true",
          })
          .ref(TimeGridAxisRef),
      ),
      hours: Array.from({ length: 24 }, (_, hour) => ({
        hour,
        label: wallTime.format(hour * 3_600_000),
        labelPart: p.part(["span", "div"], (b) =>
          b.attr("data-part", "hour-label").style({
            "--fd-calendar-minute": String(hour * 60),
          }),
        ),
      })),
      scrollToNowLabel: labels?.scrollToNow ?? "Scroll to now",
      scrollToNow: p.part("button", (b) =>
        b
          .attrs({
            "data-part": "scroll-to-now",
            type: "button",
            "aria-label": labels?.scrollToNow ?? "Scroll to now",
          })
          .on("click", TimeGridMessage.RequestedScrollToNow()),
      ),
      days: days.map((entry, index) => {
        const { day, slots, events, groups, eventColumnCount, hiddenCount, overflowKey } = entry;
        const date = Date.parse(day);
        const dateLabel = fullDate.format(date);
        const isToday = day === today;
        const selected = day === props.selectedDay;
        const past = today !== "" && day < today;

        const dayAttrs = {
          "data-today": flag(isToday),
          "data-selected": flag(selected),
          "data-past": flag(past),
        };

        const overflowLabel = `+${new Intl.NumberFormat(locale).format(hiddenCount)} ${labels?.overflow ?? "more"}`;

        return {
          day,
          label: shortDate.format(date),
          dateLabel,
          eventColumnCount,
          allDayCell: p.part("div", (b) =>
            b
              .attrs({
                "data-part": "all-day-cell",
                "data-calendar-day": day,
              })
              .style({
                gridColumn: String(index + 2),
                gridRow: `1 / span ${allDayRows}`,
              }),
          ),
          header: targetPart(
            dayKey(day),
            TimeGridMessage.PressedDay({ day }),
            {
              ...dayAttrs,
              "data-part": "day-header",
              "aria-label": dateLabel,
              "aria-current": isToday ? "date" : undefined,
              "aria-pressed": selected ? "true" : "false",
            },
            { gridColumn: String(index + 2) },
          ),
          overflow:
            hiddenCount === 0
              ? undefined
              : {
                  label: overflowLabel,
                  button: targetPart(
                    overflowKey,
                    TimeGridMessage.PressedOverflow({ day, hiddenCount }),
                    {
                      ...dayAttrs,
                      "data-part": "overflow-trigger",
                      "aria-label": `${overflowLabel}, ${dateLabel}`,
                    },
                    {
                      gridColumn: String(index + 2),
                      gridRow: String(Math.max(...strip.map(({ item }) => item.lane), -1) + 2),
                    },
                  ),
                },
          column: p.part("div", (b) => {
            const column = b
              .attrs({
                ...dayAttrs,
                "data-part": "day-column",
                "data-calendar-day": day,
                "aria-label": dateLabel,
                role: "group",
              })
              .style({ "--fd-calendar-day-column": String(index + 2) });

            const located =
              props.scrollToCurrentDay === true ? column.ref(TimeGridColumnRef.at(day)) : column;

            return props.fitTimedEvents === true
              ? located.onMount(
                  ObserveTimeGridColumn({}).pipe(
                    Mount.map((result) =>
                      "lanes" in result
                        ? TimeGridMessage.MeasuredEventLanes({ day, lanes: result.lanes })
                        : TimeGridMessage.RemovedFocusedEvent({ day, key: result.key }),
                    ),
                  ),
                )
              : located;
          }),
          laneMeasure:
            props.fitTimedEvents === true
              ? p.part("span", (b) =>
                  b.attrs({ "data-part": "lane-measure", "aria-hidden": "true" }),
                )
              : undefined,
          nowLine:
            !isToday || now === undefined
              ? undefined
              : p.part(["div", "span"], (b) =>
                  b
                    .attrs({
                      "data-part": "now-line",
                      "aria-hidden": "true",
                    })
                    .style({ "--fd-calendar-minute": String(now) }),
                ),
          changeMarker:
            change !== undefined && change.day === day && "minutes" in change
              ? marker({ "--fd-calendar-minute": String(change.minutes) })
              : undefined,
          slots: slots.map(({ minutes, key }) => ({
            key,
            minutes,
            button: targetPart(
              key,
              TimeGridMessage.PressedSlot({ day, minutes }),
              {
                "data-part": "time-slot",
                "data-calendar-day": day,
                "data-calendar-minute": String(minutes),
                "data-today": flag(isToday),
                "data-past": flag(
                  past ||
                    (isToday &&
                      model.now !== null &&
                      todaySlot !== undefined &&
                      todaySlot(minutes) < model.now),
                ),
                "data-selected": flag(selectedSlot === key),
                "aria-pressed": selectedSlot === key ? "true" : "false",
                "aria-label": `${wallTime.format(minutes * 60_000)}, ${dateLabel}`,
              },
              { "--fd-calendar-minute": String(minutes) },
            ),
          })),
          events: events.map((entry) => ({
            ...eventPart(entry, timedStyle(entry.item)),
            short: entry.item.intervalHeight < (step * 2) / 3,
          })),
          eventGroups: groups.map(({ key, minutes, end, intervalEnd, members, count }) => {
            const formattedCount = new Intl.NumberFormat(locale).format(count);

            const label = (labels?.groupedEvents ?? "{count} events").replaceAll(
              "{count}",
              () => formattedCount,
            );

            const start = wallTime.format(minutes * 60_000);
            const finish = wallTime.format(intervalEnd * 60_000);
            const range = start === finish ? start : `${start} – ${finish}`;

            const labelsByToken = new Map([
              ["{events}", label],
              ["{range}", range],
              ["{date}", dateLabel],
            ]);

            const accessibleLabel = (
              labels?.groupedEventsA11y ?? "{events}, {range}, {date}"
            ).replace(/\{(?:events|range|date)\}/gu, (token) => labelsByToken.get(token) ?? token);

            return {
              key,
              label,
              button: targetPart(
                key,
                TimeGridMessage.PressedDay({ day, groupKey: key }),
                {
                  "data-part": "timed-group",
                  "data-calendar-timed-target": key,
                  "aria-label": accessibleLabel,
                },
                {
                  "--fd-calendar-minute": String(minutes),
                  "--fd-calendar-duration": String(end - minutes),
                },
              ),
              intervals: members.map(({ key, item }) => ({
                key,
                part: p.part("span", (b) =>
                  b
                    .attrs({
                      "data-part": "grouped-interval",
                      "aria-hidden": "true",
                    })
                    .style({
                      ...timedStyle(item),
                      "--fd-calendar-event-color": colours.get(identity(item.occurrence)),
                    }),
                ),
              })),
            };
          }),
        };
      }),
    };
  },
});

/** Headless time grid using the runtime's Effect Clock. */
export const TimeGrid = TimeGridNoDeps;
