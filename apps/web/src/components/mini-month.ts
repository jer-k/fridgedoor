import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import {
  MiniMonth as CalendarMiniMonth,
  type MiniMonthEvents,
  type MiniMonthProps,
} from "@fridgedoor/calendar/ui/mini-month";
import "@fridgedoor/calendar/ui/base.css";
import { Icon, type IconGlyph } from "#components/ui/icon";
import { chevronLeft } from "#components/ui/icons/chevron-left";
import { chevronRight } from "#components/ui/icons/chevron-right";

export { MiniMonthEvents, MiniMonthProps } from "@fridgedoor/calendar/ui/mini-month";

const control = [
  "m-0 box-border grid cursor-pointer place-items-center rounded-control border bg-transparent p-0",
  "disabled:cursor-default disabled:bg-canvas disabled:text-muted enabled:active:inset-ring-2 enabled:active:inset-ring-current",
  "focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus",
].join(" ");

const monthControl = `${control} border-control text-accent enabled:hover:bg-tint`;

const dayControl = [
  control,
  "w-full border-transparent text-inherit tabular-nums enabled:hover:not-data-selected:bg-tint",
  "data-outside-month:text-muted data-today:shadow-none data-today:underline",
  "data-today:not-data-selected:border-accent data-today:not-data-selected:bg-tint",
  "data-selected:border-accent data-selected:bg-accent data-selected:text-on-accent data-selected:focus-visible:outline-on-accent",
  "forced-colors:data-selected:border-3 forced-colors:data-selected:border-double",
  "data-has-events:after:absolute data-has-events:after:inset-x-0 data-has-events:after:bottom-[0.25em] data-has-events:after:mx-auto data-has-events:after:box-border data-has-events:after:size-[0.3em]",
  "data-has-events:after:rounded-pill data-has-events:after:border data-has-events:after:border-accent data-has-events:after:bg-accent",
  "data-selected:data-has-events:after:border-current data-selected:data-has-events:after:bg-current",
].join(" ");

export const MiniMonth = <M>(
  h: Html.H<M>,
  {
    autoFocusSelectedDay,
    headingLevel = 2,
    layout = "card",
    ...options
  }: View.Child.Options<MiniMonthProps, MiniMonthEvents, NoInfer<M>> & {
    readonly headingLevel?: 2 | 3 | 4 | 5 | 6 | undefined;
    readonly autoFocusSelectedDay?: boolean;
    readonly layout?: "card" | "embedded" | undefined;
  },
) =>
  CalendarMiniMonth(h, {
    ...options,
    view: (miniMonth) => {
      const chevron = (icon: IconGlyph) =>
        h.span.class("flex rtl:-scale-x-100").children(Icon(h, { icon, size: 1.25 }));

      const header = h.header
        .class("grid grid-cols-[auto_minmax(0,1fr)_auto] items-center")
        .style({
          columnGap: "calc(var(--fd-orchard-gap) / 2)",
          marginBlockEnd: "calc(var(--fd-orchard-gap) / 2)",
        })
        .children(
          miniMonth
            .previous(h.button.class(monthControl).style({ font: "inherit" }))
            .children(chevron(chevronLeft)),
          miniMonth
            .heading(h[`h${headingLevel}`].class("m-0 text-center font-serif wrap-anywhere"))
            .style({
              fontSize: "1.25em",
              fontWeight: "610",
              letterSpacing: "var(--fd-orchard-heading-spacing)",
              lineHeight: "1.15",
            })
            .children(miniMonth.title),
          miniMonth
            .next(h.button.class(monthControl).style({ font: "inherit" }))
            .children(chevron(chevronRight)),
        );

      const narrow = new Intl.DateTimeFormat(options.props.locale, {
        weekday: "narrow",
        timeZone: "UTC",
      });

      const weekdays = miniMonth.weekdays.map(({ weekdayHeader, short, long }, index) => {
        const day = miniMonth.weeks[0]?.days[index]?.day;

        return weekdayHeader(h.th.class("text-center whitespace-nowrap text-muted"))
          .attr("aria-label", long)
          .style({ fontSize: "0.8125em", fontWeight: "650", padding: "0.4em 0" })
          .children(
            h.span.class("hidden @2xs/mini-month:inline").children(short),
            h.span
              .class("@2xs/mini-month:hidden")
              .children(day === undefined ? short : narrow.format(Date.parse(day))),
          );
      });

      const dayPadding = options.props.busyDays?.length ? "0.45em 0.6em" : "0 0.15em";

      const weeks = miniMonth.weeks.map(({ key, weekRow, days }) =>
        weekRow(h.tr.key(key)).children(
          days.map(({ day, dayCell, dayNumber, label }) =>
            dayCell(h.td.class("p-0")).children(
              dayNumber(h.button.class(dayControl))
                .attr(
                  "autofocus",
                  autoFocusSelectedDay && day === options.props.selectedDay ? "" : undefined,
                )
                .style({
                  font: "inherit",
                  fontWeight: day === options.props.selectedDay ? "700" : "inherit",
                  textUnderlineOffset: "0.12em",
                  paddingBlock: dayPadding,
                })
                .children(label),
            ),
          ),
        ),
      );

      const grid = miniMonth
        .grid(h.table)
        .children(
          h.thead(miniMonth.header(h.tr.class("border-b border-line")).children(weekdays)),
          h.tbody(weeks),
        );

      const rootClass = [
        "w-full min-w-0 overflow-visible bg-surface font-sans text-ink",
        layout === "card"
          ? "max-w-[23em] rounded-card border border-line shadow-panel"
          : "border-0 shadow-none",
      ].join(" ");

      return miniMonth
        .root(h.section.class(rootClass))
        .attrs({ "data-layout": layout })
        .style({
          "--fd-calendar-min-target-size":
            "var(--fd-mini-month-target, var(--fd-orchard-target-size))",
          colorScheme: "inherit",
          fontSize: "var(--fd-orchard-text-size)",
          lineHeight: "1.3",
          paddingBlock: "var(--fd-orchard-gap)",
          paddingInline:
            "clamp(0px, (100% - 7 * var(--fd-calendar-min-target-size) - 2px) / 2, var(--fd-orchard-gap))",
        })
        .children(
          header,
          h.div.class("@container/mini-month overflow-x-auto overscroll-x-contain").children(grid),
        );
    },
  });
