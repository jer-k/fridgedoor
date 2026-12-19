import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { MiniMonth, MiniMonthEvents, MiniMonthProps } from "../../src/components/mini-month.ts";

const OrchardMiniMonthExample = Html.component({
  name: "OrchardMiniMonthExample",
  props: MiniMonthProps,
  model: Schema.Struct({
    month: Schema.optionalKey(MiniMonthProps.fields.month),
    selectedDay: MiniMonthProps.fields.selectedDay,
  }),
  message: MiniMonthEvents,
}).make({
  init: () => ({}),
  update: {
    PressedDay: ($, { day }) => $.evolve({ selectedDay: day }),
    RequestedMonth: ($, { month }) => $.evolve({ month }),
  },
  view: (h, model) =>
    h.main.class("orchard-mini-month-example").children(
      MiniMonth(h, {
        props: { ...h.props, ...model },
        onEmit: {
          PressedDay: MiniMonthEvents.PressedDay,
          RequestedMonth: MiniMonthEvents.RequestedMonth,
        },
      }),
    ),
});

const busyMonth: MiniMonthProps = {
  month: "2026-11",
  zone: "America/Los_Angeles",
  locale: "en-US",
  now: "2026-11-02T07:30:00Z",
  weekStartsOn: 0,
  selectedDay: "2026-11-05",
  busyDays: ["2026-11-05", "2026-11-19", "2026-12-02"],
};

export const OrchardMiniMonthCases = Case.make(OrchardMiniMonthExample, {
  "busy-days": { props: busyMonth },
  "first-month": {
    props: {
      month: "0001-01",
      zone: "UTC",
      locale: "en-US",
      now: "0001-01-01T12:00:00Z",
      weekStartsOn: 0,
      busyDays: ["0001-01-03"],
      labels: { previous: "Back a month", next: "Forward a month", hasEvents: "Scheduled events" },
    },
  },
});
