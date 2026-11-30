import { View } from "@effect/ui";
import { Calendar } from "@effect/ui-kit";
import { DateTime } from "effect";
import { localDay } from "../layout-dates.ts";
import { miniMonthBehavior, MiniMonthDef, MiniMonthMessage } from "./mini-month-state.ts";
import { firstDisplayDay, flag, lastDisplayDay, weekendOf } from "./month-dates.ts";

export { MiniMonthEvents, MiniMonthProps } from "./mini-month-state.ts";

type Keyed<Tag extends string> = View.PartTarget<Tag> & {
  readonly key: (key: string) => View.PartTarget<Tag>;
};

function named<Tag extends string, R>(
  part: View.Part<Tag, [], R>,
  attributes: Readonly<Record<string, string | undefined>>,
) {
  return View.wrapPart(
    part,
    <B extends View.PartTarget<Tag>>(element: B): ReturnType<B["attr"]> => {
      const node = part(element);

      return node.attrs(attributes);
    },
  );
}

/** Headless one-month navigator that delegates control and focus behavior to UI Kit Calendar. */
export const MiniMonthNoDeps = MiniMonthDef.make({
  ...miniMonthBehavior,
  parts: (p) => {
    const { props } = p;
    const today = localDay(Date.parse(props.now), props.zone);
    const weekends = weekendOf(props.locale);
    const busy = new Set(props.busyDays);
    const numbers = new Intl.NumberFormat(props.locale);

    return p.child(Calendar, {
      props: {
        value: props.selectedDay === undefined ? null : DateTime.makeUnsafe(props.selectedDay),
        month: DateTime.makeUnsafe(`${props.month}-01`),
        today: DateTime.makeUnsafe(today),
        min: DateTime.makeUnsafe(firstDisplayDay),
        max: DateTime.makeUnsafe(lastDisplayDay),
        locale: props.locale,
        firstDayOfWeek: props.weekStartsOn,
      },
      onEmit: {
        Picked: ({ date }) => MiniMonthMessage.PressedDay({ day: DateTime.formatIsoDateUtc(date) }),
        RequestedMonth: ({ month }) =>
          MiniMonthMessage.RequestedMonth({ month: DateTime.formatIsoDateUtc(month).slice(0, 7) }),
      },
      parts: (calendar) => {
        const month = calendar.months[0];

        return {
          title: month.title,
          root: named(calendar.root, {
            "data-part": "root",
            "data-fridgedoor-calendar": "",
            "data-view": "mini-month",
          }),
          heading: named(month.heading, { "data-part": "heading" }),
          grid: named(month.grid, { "data-part": "grid" }),
          previous: named(calendar.previous, {
            "data-part": "previous",
            "aria-label": props.labels?.previous ?? "Previous month",
          }),
          next: named(calendar.next, {
            "data-part": "next",
            "aria-label": props.labels?.next ?? "Next month",
          }),
          header: p.part("tr", (b) => b.attr("data-part", "header-row")),
          weekdays: calendar.weekdays.map((names, index) => ({
            ...names,
            weekdayHeader: View.wrapPart(
              calendar.weekday,
              <B extends Keyed<"th">>(element: B): ReturnType<B["attr"]> =>
                calendar.weekday({ element, index }).attr("data-part", "weekday-header"),
            ),
          })),
          weeks: month.weeks.map((week) => ({
            key: week.map(DateTime.formatIsoDateUtc).join("/"),
            weekRow: p.part("tr", (b) => b.attr("data-part", "week-row")),
            days: week.map((date) => {
              const day = DateTime.formatIsoDateUtc(date);
              const instant = new Date(DateTime.toEpochMillis(date));
              const hasEvents = busy.has(day);

              return {
                day,
                label: numbers.format(instant.getUTCDate()),
                dayCell: View.wrapPart(
                  month.cell,
                  <B extends Keyed<"td">>(element: B): ReturnType<B["attr"]> =>
                    month.cell({ element, date }).attr("data-part", "day-cell"),
                ),
                dayNumber: View.wrapPart(
                  month.day,
                  <B extends Keyed<"button">>(element: B): ReturnType<B["attr"]> =>
                    month.day({ element, date }).attrs({
                      "data-part": "day-number",
                      "data-weekend": flag(weekends.has(instant.getUTCDay())),
                      "data-past": flag(day < today),
                      "data-has-events": flag(hasEvents),
                      "aria-description": hasEvents
                        ? (props.labels?.hasEvents ?? "Has events")
                        : undefined,
                    }),
                ),
              };
            }),
          })),
        };
      },
    });
  },
});

/** Headless mini-month navigator with no additional domain Layers required. */
export const MiniMonth = MiniMonthNoDeps;
