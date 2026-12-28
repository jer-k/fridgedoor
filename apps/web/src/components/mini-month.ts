import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import {
  MiniMonth as CalendarMiniMonth,
  type MiniMonthEvents,
  type MiniMonthProps,
} from "@fridgedoor/calendar/ui/mini-month";
import "./mini-month.css";

export { MiniMonthEvents, MiniMonthProps } from "@fridgedoor/calendar/ui/mini-month";

export const MiniMonth = <M>(
  h: Html.H<M>,
  {
    autoFocusSelectedDay,
    headingLevel = 2,
    ...options
  }: View.Child.Options<MiniMonthProps, MiniMonthEvents, NoInfer<M>> & {
    readonly headingLevel?: 2 | 3 | 4 | 5 | 6 | undefined;
    readonly autoFocusSelectedDay?: boolean;
  },
) =>
  CalendarMiniMonth(h, {
    ...options,
    view: (miniMonth) => {
      const chevron = (glyph: string) =>
        h.span.class("fd-mini-month__chevron").attr("aria-hidden", "true").children(glyph);

      const header = h.header
        .class("fd-mini-month__header")
        .children(
          miniMonth.previous(h.button).children(chevron("‹")),
          miniMonth.heading(h[`h${headingLevel}`]).children(miniMonth.title),
          miniMonth.next(h.button).children(chevron("›")),
        );

      const weekdays = miniMonth.weekdays.map(({ weekdayHeader, short }) =>
        weekdayHeader(h.th).children(short),
      );

      const weeks = miniMonth.weeks.map(({ key, weekRow, days }) =>
        weekRow(h.tr.key(key)).children(
          days.map(({ day, dayCell, dayNumber, label }) =>
            dayCell(h.td).children(
              dayNumber(h.button)
                .attr(
                  "autofocus",
                  autoFocusSelectedDay && day === options.props.selectedDay ? "" : undefined,
                )
                .children(label),
            ),
          ),
        ),
      );

      const grid = miniMonth
        .grid(h.table)
        .children(h.thead(miniMonth.header(h.tr).children(weekdays)), h.tbody(weeks));

      return miniMonth
        .root(h.section.class("fd-mini-month"))
        .children(header, h.div.class("fd-mini-month__scroll").children(grid));
    },
  });
