import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { DateNavigator } from "../../src/components/date-navigator.ts";
import { Button } from "#components/ui/button";
import { Dialog } from "#components/ui/dialog";
import { calendar as calendarIcon } from "#components/ui/icons/calendar";
import { Stack } from "#components/ui/stack";

const Message = UiSchema.TaggedEnum({
  PressedPrevious: {},
  PressedNext: {},
  PressedToday: {},
  OpenedJumpToDate: {},
  ClosedJumpToDate: {},
  PickedRange: { index: Schema.Literals([0, 1, 2]) },
});

export const dateNavigatorExampleProps = Schema.Struct({
  previousRange: Schema.String,
  todayRange: Schema.String,
  nextRange: Schema.String,
  previousLabel: Schema.String,
  nextLabel: Schema.String,
  todayLabel: Schema.optionalKey(Schema.String),
  jumpToDate: Schema.optionalKey(Schema.Boolean),
  initialIndex: Schema.optionalKey(Schema.Literals([0, 1, 2])),
  loading: Schema.optionalKey(Schema.Boolean),
  unavailable: Schema.optionalKey(Schema.Boolean),
  direction: Schema.optionalKey(Schema.Literals(["ltr", "rtl"])),
  density: Schema.optionalKey(Schema.Literal("wall")),
});

export const DateNavigatorExample = Html.component({
  name: "DateNavigatorExample",
  props: dateNavigatorExampleProps,
  model: Schema.Struct({ index: Schema.Literals([0, 1, 2]), jumpOpen: Schema.Boolean }),
  message: Message,
}).make({
  init: ({ props }) => ({ index: props.initialIndex ?? 1, jumpOpen: false }),
  update: {
    PressedPrevious: ($) => $.evolve({ index: $.model.index === 2 ? 1 : 0 }),
    PressedNext: ($) => $.evolve({ index: $.model.index === 0 ? 1 : 2 }),
    PressedToday: ($) => $.evolve({ index: 1 }),
    OpenedJumpToDate: ($) => $.evolve({ jumpOpen: true }),
    ClosedJumpToDate: ($) => $.evolve({ jumpOpen: false }),
    PickedRange: ($, { index }) => $.evolve({ index, jumpOpen: false }),
  },
  view: (h, { index, jumpOpen }) => {
    const { previousRange, todayRange, nextRange, direction, density, unavailable, jumpToDate } =
      h.props;

    const ranges = [
      [0, previousRange],
      [1, todayRange],
      [2, nextRange],
    ] as const;

    const jump =
      jumpToDate &&
      Dialog(h, {
        open: jumpOpen,
        title: "Jump to date",
        trigger: (part) =>
          Button(h, {
            iconOnly: true,
            icon: calendarIcon,
            label: "Jump to date",
            disabled: unavailable,
            keepFocusWhenDisabled: true,
            part,
          }),
        onOpen: Message.OpenedJumpToDate(),
        onClose: Message.ClosedJumpToDate(),
        children: [
          Stack(h, {
            children: ranges.map(([index, range]) =>
              Button(h, {
                label: range,
                onPress: Message.PickedRange({ index }),
              }),
            ),
          }),
        ],
        actions: (close) => [Button(h, { label: "Cancel", part: close })],
      });

    return h.div.attrs({ dir: direction, "data-density": density }).children(
      DateNavigator(h, {
        ...h.props,
        label: ranges[index][1],
        previousDisabled: unavailable || index === 0,
        nextDisabled: unavailable || index === 2,
        todayDisabled: unavailable || index === 1,
        onPrevious: Message.PressedPrevious(),
        onNext: Message.PressedNext(),
        onToday: Message.PressedToday(),
        action: jump,
      }),
    );
  },
});

const week = {
  previousRange: "November 30–December 6, 2026",
  todayRange: "December 7–13, 2026",
  nextRange: "December 14–20, 2026",
  previousLabel: "Previous week",
  nextLabel: "Next week",
};

export const DateNavigatorCases = Case.make(DateNavigatorExample, {
  week: { props: week },
  day: {
    props: {
      previousRange: "Thursday, December 10, 2026",
      todayRange: "Friday, December 11, 2026",
      nextRange: "Saturday, December 12, 2026",
      previousLabel: "Previous day",
      nextLabel: "Next day",
    },
  },
  month: {
    props: {
      previousRange: "November 2026",
      todayRange: "December 2026",
      nextRange: "January 2027",
      previousLabel: "Previous month",
      nextLabel: "Next month",
      jumpToDate: true,
    },
  },
  loading: {
    props: {
      ...week,
      todayRange: "Loading date…",
      loading: true,
      unavailable: true,
      jumpToDate: true,
    },
  },
  boundary: { props: { ...week, initialIndex: 0 } },
  end: { props: { ...week, initialIndex: 2 } },
  rtl: {
    props: {
      direction: "rtl",
      previousRange: "٣٠ نوفمبر – ٦ ديسمبر ٢٠٢٦",
      todayRange: "٧–١٣ ديسمبر ٢٠٢٦",
      nextRange: "١٤–٢٠ ديسمبر ٢٠٢٦",
      previousLabel: "الأسبوع السابق",
      nextLabel: "الأسبوع التالي",
      todayLabel: "اليوم",
    },
  },
  wall: { props: { ...week, density: "wall" } },
} as const);
