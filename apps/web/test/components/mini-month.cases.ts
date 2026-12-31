import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { MiniMonth, MiniMonthEvents, MiniMonthProps } from "../../src/components/mini-month.ts";

export const miniMonthExampleProps = Schema.Struct({
  ...MiniMonthProps.fields,
  direction: Schema.optionalKey(Schema.Literals(["ltr", "rtl"])),
  layout: Schema.optionalKey(Schema.Literals(["card", "embedded"])),
});

export const OrchardMiniMonthExample = Html.component({
  name: "OrchardMiniMonthExample",
  props: miniMonthExampleProps,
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
  view: (h, model) => {
    const { direction, layout, ...props } = h.props;

    return h.div
      .class("box-border grid w-full min-w-0 justify-items-center")
      .attr("dir", direction)
      .children(
        MiniMonth(h, {
          props: { ...props, ...model },
          layout,
          onEmit: {
            PressedDay: MiniMonthEvents.PressedDay,
            RequestedMonth: MiniMonthEvents.RequestedMonth,
          },
        }),
      );
  },
});

const ordinaryMonth: MiniMonthProps = {
  month: "2026-11",
  zone: "America/Los_Angeles",
  locale: "en-US",
  now: "2026-11-02T07:30:00Z",
  weekStartsOn: 0,
};

const busyMonth: MiniMonthProps = {
  ...ordinaryMonth,
  selectedDay: "2026-11-05",
  busyDays: ["2026-11-05", "2026-11-19", "2026-12-02"],
};

export const OrchardMiniMonthCases = Case.make(OrchardMiniMonthExample, {
  normal: { props: ordinaryMonth },
  "busy-days": { props: busyMonth },
  today: {
    props: {
      ...ordinaryMonth,
      now: "2026-11-05T19:30:00Z",
      selectedDay: "2026-11-05",
      busyDays: ["2026-11-05"],
    },
  },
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
  "last-month": {
    props: {
      month: "9998-12",
      selectedDay: "9998-12-31",
      zone: "UTC",
      locale: "en-US",
      now: "9998-12-01T12:00:00Z",
      weekStartsOn: 0,
    },
  },
  french: {
    props: {
      ...ordinaryMonth,
      locale: "fr-FR",
      weekStartsOn: 1,
      selectedDay: "2026-11-16",
    },
  },
  rtl: {
    props: {
      ...ordinaryMonth,
      locale: "ar-EG",
      weekStartsOn: 6,
      selectedDay: "2026-11-16",
      direction: "rtl",
    },
  },
  embedded: { props: { ...busyMonth, layout: "embedded" } },
});
