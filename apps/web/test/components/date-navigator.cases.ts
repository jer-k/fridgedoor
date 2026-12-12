import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { DateNavigator } from "../../src/components/date-navigator.ts";

const Message = UiSchema.TaggedEnum({
  PressedPrevious: {},
  PressedNext: {},
  PressedToday: {},
});

export const DateNavigatorExample = Html.component({
  name: "DateNavigatorExample",
  props: Schema.Struct({
    previousRange: Schema.String,
    todayRange: Schema.String,
    nextRange: Schema.String,
    previousLabel: Schema.String,
    nextLabel: Schema.String,
    todayLabel: Schema.optional(Schema.String),
    direction: Schema.optional(Schema.Literals(["ltr", "rtl"])),
    density: Schema.optional(Schema.Literal("wall")),
  }),
  model: Schema.Literals([0, 1, 2]),
  message: Message,
}).make({
  init: () => 1,
  update: {
    PressedPrevious: ({ model }) => (model === 2 ? 1 : 0),
    PressedNext: ({ model }) => (model === 0 ? 1 : 2),
    PressedToday: () => 1,
  },
  view: (h, index) => {
    const { previousRange, todayRange, nextRange, direction, density } = h.props;

    return h.div.attrs({ dir: direction, "data-density": density }).children(
      DateNavigator(h, {
        ...h.props,
        label: ([previousRange, todayRange, nextRange] as const)[index],
        previousDisabled: index === 0,
        nextDisabled: index === 2,
        todayDisabled: index === 1,
        onPrevious: Message.PressedPrevious(),
        onNext: Message.PressedNext(),
        onToday: Message.PressedToday(),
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
    },
  },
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
