import type { Component } from "@effect/ui";
import { UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Case } from "@effect/ui/testing";
import { Schema } from "effect";
import { MiniMonth, MiniMonthProps } from "../../src/ui/mini-month.ts";

/** A selected busy day and a separate today for the mini-month fixtures. */
export const busyMonth: MiniMonthProps = {
  month: "2026-11",
  zone: "America/Los_Angeles",
  locale: "en-US",
  now: "2026-11-02T07:30:00Z",
  selectedDay: "2026-11-05",
  busyDays: ["2026-11-05", "2026-11-19", "2026-12-02"],
  weekStartsOn: 0,
};

/** Example table markup for the composed Calendar parts. */
export function MiniMonthMarkup<M>(
  h: Html.Tags<M>,
  miniMonth: Component.Headless.Parts<typeof MiniMonth>,
) {
  return miniMonth
    .root(h.section)
    .children(
      h.header
        .style({ display: "flex", alignItems: "center", justifyContent: "space-between" })
        .children(
          miniMonth.previous(h.button).children("‹"),
          miniMonth.heading(h.h2).children(miniMonth.title),
          miniMonth.next(h.button).children("›"),
        ),
      miniMonth
        .grid(h.table)
        .children(
          h.thead(
            miniMonth
              .header(h.tr)
              .children(
                miniMonth.weekdays.map(({ weekdayHeader, short }) =>
                  weekdayHeader(h.th).children(short),
                ),
              ),
          ),
          h.tbody(
            miniMonth.weeks.map(({ key, weekRow, days }) =>
              weekRow(h.tr.key(key)).children(
                days.map(({ dayCell, dayNumber, label }) =>
                  dayCell(h.td).children(dayNumber(h.button).children(label)),
                ),
              ),
            ),
          ),
        ),
    );
}

const ExampleMessage = UiSchema.TaggedEnum({
  PressedDay: { day: Schema.String },
  RequestedMonth: { month: Schema.String },
});

const MiniMonthExample = Html.component({
  name: "MiniMonthExample",
  props: MiniMonthProps,
  model: Schema.Struct({ month: Schema.String, day: Schema.NullOr(Schema.String) }),
  message: ExampleMessage,
}).make({
  init: ({ props }) => ({ month: props.month, day: props.selectedDay ?? null }),
  update: {
    PressedDay: ($, { day }) => $.evolve({ day }),
    RequestedMonth: ($, { month }) => $.evolve({ month }),
  },
  view: (h, model) => {
    const props = { ...h.props, month: model.month };

    if (model.day !== null) props.selectedDay = model.day;

    return h.main(
      MiniMonth(h, {
        props,
        onEmit: {
          PressedDay: ExampleMessage.PressedDay,
          RequestedMonth: ExampleMessage.RequestedMonth,
        },
        view: (miniMonth) => MiniMonthMarkup(h, miniMonth),
      }),
    );
  },
});

/** Mini-month navigator fixtures. */
export const MiniMonthCases = Case.make(MiniMonthExample, {
  "busy-days": { props: busyMonth },
});
