import { Predicate } from "effect";
import { localDay } from "../layout-dates.ts";
import { allDayLanes, dayOverflow } from "../layout.ts";
import { identity, occurrenceKey, occurrenceTarget } from "./agenda-state.ts";
import { clampDisplayDay, flag, isoWeek, weekendOf } from "./month-dates.ts";
import {
  isMonthNavigationKey,
  MonthDayRef,
  monthGridBehavior,
  MonthGridDef,
  MonthGridMessage,
  tabStopOf,
  weeksOf,
} from "./month-state.ts";

export {
  MonthGridEvents,
  MonthGridMessage,
  MonthGridModel,
  MonthGridProps,
} from "./month-state.ts";

export { identity as calendarOccurrenceId } from "./agenda-state.ts";

/** Headless month grid of local dates, occurrence lanes and per-date overflow controls. */
export const MonthGridNoDeps = MonthGridDef.make({
  ...monthGridBehavior,
  parts: (p, model) => {
    const pending = model.pending;

    const props = pending?.day.startsWith(p.props.month)
      ? { ...p.props, month: pending.fromMonth }
      : p.props;

    const { labels, locale, month, zone } = props;
    const weeks = weeksOf(props);
    const today = localDay(Date.parse(props.now), zone);
    const tabStop = tabStopOf(props, model, weeks.flat());
    const weekend = weekendOf(locale);
    const dateOptions = { calendar: "gregory", timeZone: "UTC" } as const;

    const monthName = new Intl.DateTimeFormat(locale, {
      ...dateOptions,
      month: "long",
      year: "numeric",
    }).format(Date.parse(`${month}-01`));

    const fullDate = new Intl.DateTimeFormat(locale, { ...dateOptions, dateStyle: "full" });
    const weekdayShort = new Intl.DateTimeFormat(locale, { ...dateOptions, weekday: "short" });
    const weekdayLong = new Intl.DateTimeFormat(locale, { ...dateOptions, weekday: "long" });

    const clock = {
      timeZone: zone,
      hour: "numeric",
      minute: "2-digit",
    } as const;

    const shortTime = new Intl.DateTimeFormat(locale, clock);
    const time = new Intl.DateTimeFormat(locale, { ...clock, timeZoneName: "shortOffset" });

    const numbers = new Intl.NumberFormat(locale);
    const plurals = new Intl.PluralRules(locale);

    const entries = new Map(props.occurrences.map((entry) => [identity(entry.occurrence), entry]));
    const occurrences = Array.from(entries.values(), ({ occurrence }) => occurrence);

    const maxVisible = props.maxVisible ?? 2;
    const hasWeeks = props.showWeekNumbers === true;
    const weekLabel = labels?.week ?? "Week";

    return {
      title: monthName,
      root: p.part((b) =>
        b
          .attrs({
            "data-calendar-root": "",
            "data-part": "root",
            "data-view": "month",
            "data-week-numbers": flag(hasWeeks),
            role: "grid",
            dir: props.direction ?? "ltr",
            "aria-label": monthName,
          })
          .on("focusout", (payload) =>
            Predicate.hasProperty(payload, "within") && payload.within === false
              ? MonthGridMessage.LeftGrid()
              : undefined,
          ),
      ),
      header: p.part((b) => b.attrs({ "data-part": "header-row", role: "row" })),
      weekNumberHeader: hasWeeks
        ? p.part((b) => b.attrs({ "data-part": "weekday-header", role: "columnheader" }))
        : undefined,
      weekLabel,
      weekdays: (weeks[0] ?? []).map((day) => {
        const instant = Date.parse(day);

        return {
          label: weekdayShort.format(instant),
          weekdayHeader: p.part((b) =>
            b.attrs({
              "data-part": "weekday-header",
              "data-weekend": flag(weekend.has(new Date(instant).getUTCDay())),
              role: "columnheader",
              "aria-label": weekdayLong.format(instant),
            }),
          ),
        };
      }),
      weeks: weeks.map((days) => {
        const first = days[0] ?? `${month}-01`;
        const lanes = allDayLanes(occurrences, days, zone, { includeSingleDayTimed: true });
        const overflow = dayOverflow(lanes, maxVisible);

        const visibleLanes = lanes.items.reduce(
          (count, { lane }) => (lane < maxVisible ? Math.max(count, lane + 1) : count),
          0,
        );

        const overflowRow = visibleLanes + 2;
        const hasOverflow = overflow.some(({ hiddenCount }) => hiddenCount > 0);
        const monday = days.find((day) => new Date(day).getUTCDay() === 1) ?? first;

        return {
          key: first,
          weekRow: p.part("div", (b) =>
            b
              .attrs({ "data-part": "week-row", role: "row" })
              .style({ "--fd-calendar-row-count": String(visibleLanes + (hasOverflow ? 2 : 1)) }),
          ),
          weekNumber: hasWeeks
            ? {
                label: numbers.format(isoWeek(monday)),
                part: p.part((b) => b.attrs({ "data-part": "week-number", role: "rowheader" })),
              }
            : undefined,
          days: overflow.map(({ day, visible, hiddenCount }, column) => {
            const instant = Date.parse(day);
            const disabled = clampDisplayDay(day) !== day;
            const dateLabel = fullDate.format(instant);
            const total = visible.length + hiddenCount;

            const eventCount =
              props.showEventCounts && total > 0 && !disabled ? numbers.format(total) : undefined;

            const eventCountLabel =
              eventCount !== undefined
                ? (
                    labels?.eventCountLabel?.[plurals.select(total)] ??
                    labels?.eventCountLabel?.other ??
                    (total === 1 ? "{count} event" : "{count} events")
                  ).replaceAll("{count}", eventCount)
                : undefined;

            const state = {
              "data-today": flag(day === today),
              "data-selected": flag(day === props.selectedDay),
              "data-outside-month": flag(!day.startsWith(month)),
              "data-weekend": flag(weekend.has(new Date(instant).getUTCDay())),
              "data-past": flag(day < today),
            };

            const count = numbers.format(hiddenCount);
            const category = plurals.select(hiddenCount);

            const overflowLabel =
              labels?.overflowLabel?.[category] ??
              labels?.overflowLabel?.other ??
              (hiddenCount === 1 ? "{count} more event" : "{count} more events");

            return {
              day,
              label: numbers.format(new Date(instant).getUTCDate()),
              weekday: weekdayShort.format(instant),
              eventCount,
              dayCell: p.part((b) =>
                b.attrs({
                  "data-part": "day-cell",
                  "data-calendar-day": day,
                  role: "gridcell",
                  "aria-selected": day === props.selectedDay ? "true" : "false",
                  ...state,
                }),
              ),
              dayNumber: p.part("button", (b) =>
                b
                  .attrs({
                    "data-part": "day-number",
                    type: "button",
                    tabindex: day === tabStop ? "0" : "-1",
                    "aria-label": eventCountLabel ? `${dateLabel}, ${eventCountLabel}` : dateLabel,
                    "aria-current": day === today ? "date" : undefined,
                    "data-disabled": flag(disabled),
                    ...state,
                  })
                  .disabled(disabled)
                  .ref(MonthDayRef.at(day))
                  .on("focus", MonthGridMessage.FocusedDay({ day }))
                  .on("click", MonthGridMessage.PressedDay({ day }))
                  .on(
                    "keydown",
                    ({ key, alt, ctrl, meta, shift }) =>
                      !alt && !ctrl && !meta && !shift && isMonthNavigationKey(key)
                        ? MonthGridMessage.PressedKey({ day, move: key })
                        : undefined,
                    { preventDefault: true },
                  ),
              ),
              events: visible
                .filter((item) => item.column === column)
                .map((item) => {
                  const { occurrence } = item;
                  const target = occurrenceTarget(day, occurrence);
                  const key = occurrenceKey(target);

                  const isSelected =
                    props.selectedOccurrence !== undefined &&
                    key === occurrenceKey(props.selectedOccurrence);

                  const spansDays =
                    item.columnSpan > 1 || item.continuesBefore || item.continuesAfter;

                  const title = occurrence.event.title;

                  const timing = item.continuesBefore
                    ? (labels?.continues ?? "Continues")
                    : "startInstant" in occurrence
                      ? time.format(Date.parse(occurrence.startInstant))
                      : (labels?.allDay ?? "All day");

                  return {
                    key,
                    occurrenceId: identity(occurrence),
                    title,
                    time: timing,
                    startTime:
                      !spansDays && "startInstant" in occurrence
                        ? shortTime.format(Date.parse(occurrence.startInstant))
                        : undefined,
                    continuesBefore: item.continuesBefore,
                    continuesAfter: item.continuesAfter,
                    event: p.part("button", (b) =>
                      b
                        .attrs({
                          type: "button",
                          "data-part": "event",
                          "data-calendar-occurrence": identity(occurrence),
                          "data-all-day": flag(item.allDay),
                          "data-spans-days": flag(spansDays),
                          "data-selected": flag(isSelected),
                          "data-continues-before": flag(item.continuesBefore),
                          "data-continues-after": flag(item.continuesAfter),
                          "aria-label": `${title}, ${timing}, ${dateLabel}`,
                          "aria-pressed": isSelected ? "true" : "false",
                        })
                        .style({
                          "--fd-calendar-event-color": entries.get(identity(occurrence))?.colour,
                          "--fd-calendar-event-span": String(item.columnSpan),
                          "--fd-calendar-event-row": String(item.lane + 2),
                        })
                        .on("click", MonthGridMessage.PressedOccurrence(target)),
                    ),
                  };
                }),
              overflow:
                hiddenCount === 0
                  ? undefined
                  : {
                      hiddenCount,
                      label: (labels?.overflow ?? "+{count} more").replaceAll("{count}", count),
                      trigger: p.part("button", (b) =>
                        b
                          .attrs({
                            type: "button",
                            "data-part": "overflow-trigger",
                            "aria-label": `${overflowLabel.replaceAll("{count}", count)}, ${dateLabel}`,
                          })
                          .style({ gridRow: String(overflowRow) })
                          .on("click", MonthGridMessage.PressedOverflow({ day })),
                      ),
                    },
            };
          }),
        };
      }),
    };
  },
});

/** Headless month grid with no additional domain Layers required. */
export const MonthGrid = MonthGridNoDeps;
