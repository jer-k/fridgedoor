import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { SegmentedControl } from "../../../src/components/ui/segmented-control.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const option = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  disabled: Schema.optional(Schema.Boolean),
});

const Message = UiSchema.TaggedEnum({
  PickedView: { control: Schema.String, view: Schema.String },
});

const Picks = Schema.Record(Schema.String, Schema.String);

export const SegmentedControlExample = Html.component({
  name: "SegmentedControlExample",
  props: Schema.Struct({
    label: Schema.String,
    value: Schema.String,
    options: Schema.Array(option),
    refuses: Schema.optional(Schema.String),
    narrow: Schema.optional(Schema.Boolean),
    rtl: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({ picked: Schema.NullOr(Schema.String), asked: Schema.Int }),
  message: Message,
}).make({
  init: () => ({ picked: null, asked: 0 }),
  update: {
    PickedView: ($, { view }) =>
      $.evolve({
        picked: view === $.props.refuses ? $.model.picked : view,
        asked: $.model.asked + 1,
      }),
  },
  view: (h, { picked, asked }) => {
    const value = picked ?? h.props.value;

    return h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .attr("dir", h.props.rtl === true ? "rtl" : "ltr")
      .children(
        h.div.class(h.props.narrow === true ? "fd-showcase-narrow" : "fd-showcase-row").children(
          SegmentedControl(h, {
            key: "example",
            label: h.props.label,
            value,
            options: h.props.options,
            onSelect: (view) => Message.PickedView({ control: "example", view }),
          }),
        ),
        h.output(`Showing ${value}. Picks: ${asked}`),
      );
  },
});

const day = { value: "day", label: "Day" };

const week = { value: "week", label: "Week" };

const month = { value: "month", label: "Month" };

const three = [day, week, month];

const two = [
  { value: "board", label: "Board" },
  { value: "list", label: "List" },
];

const five = [
  { value: "agenda", label: "Agenda" },
  day,
  week,
  month,
  { value: "people", label: "People" },
];

const long = [
  { value: "mine", label: "Only my own chores and routines" },
  { value: "everyone", label: "Everyone in the household, including grandparents" },
  { value: "done", label: "Done" },
];

const unbroken = [
  { value: "short", label: "Day" },
  { value: "long", label: "Supercalifragilisticexpialidocioushousehold" },
];

const calendar = { label: "Calendar view", value: "week", options: three };

/** SegmentedControl props for the workbench, the story and tests. */
export const segmentedControlExamples = {
  three: { props: calendar },
  two: { props: { label: "Task layout", value: "board", options: two } },
  five: { props: { label: "Calendar view", value: "week", options: five } },
  fiveNarrow: { props: { label: "Calendar view", value: "week", options: five, narrow: true } },
  four: {
    props: { label: "Calendar view", value: "day", options: five.slice(0, 4), narrow: true },
  },
  disabled: { props: { ...calendar, options: [day, week, { ...month, disabled: true }] } },
  long: { props: { label: "Whose tasks", value: "mine", options: long, narrow: true } },
  unbroken: { props: { label: "Range", value: "long", options: unbroken, narrow: true } },
  refused: { props: { ...calendar, refuses: "month" } },
  rtl: { props: { ...calendar, rtl: true } },
} as const;

/** SegmentedControl states as cases. */
export const SegmentedControlCases = Case.make(SegmentedControlExample, segmentedControlExamples);

/** Every variant and state of SegmentedControl, for the library overview. */
export const SegmentedControlShowcase = Html.component({
  name: "SegmentedControlShowcase",
  model: Schema.Struct({ picks: Picks }),
  message: Message,
}).make({
  init: () => ({ picks: {} }),
  update: {
    PickedView: ($, { control, view }) =>
      $.evolve({
        picks: control === "refused" ? $.model.picks : { ...$.model.picks, [control]: view },
      }),
  },
  view: (h, { picks }) => {
    const control = (
      name: string,
      label: string,
      initial: string,
      options: ReadonlyArray<typeof option.Type>,
    ) =>
      SegmentedControl(h, {
        key: name,
        label,
        value: picks[name] ?? initial,
        options,
        onSelect: (view) => Message.PickedView({ control: name, view }),
      });

    return h.div
      .class("fd-showcase")
      .children(
        ShowcaseRow(h, "Three options", control("three", "Calendar view", "week", three)),
        ShowcaseRow(h, "Two options", control("two", "Task layout", "board", two)),
        ShowcaseRow(h, "Five options", control("five", "Household calendar view", "agenda", five)),
        ShowcaseRow(
          h,
          "Four and five options in 320px",
          h.div
            .class("fd-showcase-narrow")
            .children(
              control("four", "Compact calendar view", "day", five.slice(0, 4)),
              control("five-narrow", "Narrow calendar view", "week", five),
            ),
        ),
        ShowcaseRow(
          h,
          "A disabled option",
          control("disabled", "Planning range", "day", [day, week, { ...month, disabled: true }]),
        ),
        ShowcaseRow(
          h,
          "Long and unbroken labels in 320px",
          h.div
            .class("fd-showcase-narrow")
            .children(
              control("long", "Whose tasks", "mine", long),
              control("unbroken", "Range", "long", unbroken),
            ),
        ),
        ShowcaseRow(
          h,
          "Refuses every pick",
          control("refused", "Locked calendar view", "week", three),
        ),
        ShowcaseRow(
          h,
          "Right to left",
          h.div.attr("dir", "rtl").children(control("rtl", "Right-to-left view", "day", three)),
        ),
      );
  },
});

/** SegmentedControl's entry in the library overview. */
export const showcase: Showcase = {
  group: "Actions",
  name: "Segmented control",
  component: SegmentedControlShowcase,
};
