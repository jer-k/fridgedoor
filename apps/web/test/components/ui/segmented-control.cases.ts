import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Card } from "../../../src/components/ui/card.ts";
import { SegmentedControl } from "../../../src/components/ui/segmented-control.ts";
import { Tabs } from "../../../src/components/ui/tabs.ts";
import type { Showcase } from "./showcase.ts";

const option = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  disabled: Schema.optional(Schema.Boolean),
});

const Message = UiSchema.TaggedEnum({
  PickedView: { control: Schema.String, view: Schema.String },
});

export const segmentedControlExampleProps = Schema.Struct({
  label: Schema.String,
  value: Schema.String,
  options: Schema.Array(option),
  refuses: Schema.optional(Schema.String),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
});

const example = (
  h: Html.H<typeof Message.Type>,
  { label, options, rtl, narrow }: typeof segmentedControlExampleProps.Type,
  value: string,
  key: string,
) =>
  h.div
    .class("min-w-0", narrow === true ? "w-full max-w-[320px]" : "w-fit max-w-full")
    .attr("dir", rtl === true ? "rtl" : "ltr")
    .children(
      SegmentedControl(h, {
        key,
        label,
        value,
        options,
        onSelect: (view) => Message.PickedView({ control: key, view }),
      }),
    );

export const SegmentedControlExample = Html.component({
  name: "SegmentedControlExample",
  props: segmentedControlExampleProps,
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
      .class("grid min-w-0 grid-cols-1 gap-2")
      .children(
        example(h, h.props, value, "example"),
        h.output
          .class("text-caption text-muted wrap-anywhere")
          .children(`Showing ${value}. Picks: ${asked}`),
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

export const SegmentedControlCases = Case.make(SegmentedControlExample, segmentedControlExamples);

export const SegmentedControlShowcase = Html.component({
  name: "SegmentedControlShowcase",
  model: Schema.Struct({ picks: Schema.Record(Schema.String, Schema.String) }),
  message: Message,
}).make({
  init: () => ({ picks: {} }),
  update: {
    PickedView: ($, { control, view }) =>
      $.evolve({
        picks:
          control === "refused" && view === segmentedControlExamples.refused.props.refuses
            ? $.model.picks
            : { ...$.model.picks, [control]: view },
      }),
  },
  view: (h, { picks }) => {
    const sample = (
      key: keyof typeof segmentedControlExamples,
      caption: string,
      label?: string,
    ) => {
      const { props } = segmentedControlExamples[key];

      return h.div
        .class("grid min-w-0 grid-cols-1 gap-2")
        .children(
          h.p.class("m-0 text-caption text-muted wrap-anywhere").children(caption),
          example(h, { ...props, label: label ?? props.label }, picks[key] ?? props.value, key),
        );
    };

    return h.div
      .class("@container mx-auto w-full max-w-5xl min-w-0")
      .children(
        h.div
          .class("grid min-w-0 grid-cols-1 items-start gap-6 @3xl:grid-cols-2")
          .children(
            sample("two", "Two options"),
            sample("three", "Three options"),
            sample("five", "Five options", "Household calendar view"),
            sample("rtl", "Right to left", "Right-to-left view"),
            sample("four", "Four options in 320px", "Compact calendar view"),
            sample("fiveNarrow", "Five options in 320px", "Narrow calendar view"),
            sample("disabled", "Disabled option", "Planning range"),
            sample("refused", "Refused pick · Month", "Calendar with restricted views"),
            sample("long", "Long labels"),
            sample("unbroken", "Unbroken word"),
          ),
      );
  },
});

const ListName = Schema.Literals(["Groceries", "Errands"]);

const Order = Schema.Literals(["List", "By aisle"]);

const groceries = [
  { name: "Milk", aisle: "Dairy" },
  { name: "Apples", aisle: "Produce" },
  { name: "Yogurt", aisle: "Dairy" },
  { name: "Carrots", aisle: "Produce" },
];

const byAisle = Map.groupBy(groceries, (grocery) => grocery.aisle);

const ListsMessage = UiSchema.TaggedEnum({
  SelectedList: { list: ListName },
  ChangedOrder: { order: Order },
});

export const ListsExample = Html.component({
  name: "ListsExample",
  model: Schema.Struct({ list: ListName, order: Order }),
  message: ListsMessage,
}).make({
  init: () => ({ list: "Groceries", order: "List" }),
  update: {
    SelectedList: ($, { list }) => $.evolve({ list }),
    ChangedOrder: ($, { order }) => $.evolve({ order }),
  },
  view: (h, { list, order }) => {
    const items = (names: ReadonlyArray<string>) =>
      h.ul
        .class("m-0 grid gap-2 ps-5 wrap-anywhere")
        .children(names.map((name) => h.li.key(name).children(name)));

    return h.div.class("max-w-xl min-w-0").children(
      Tabs(h, {
        key: "lists",
        label: "Household lists",
        tabs: ListName.literals.map((value) => ({ value, label: value })),
        value: list,
        onSelect: (next) => ListsMessage.SelectedList({ list: next }),
        panel: (active) =>
          active === "Errands"
            ? Card(h, { children: [items(["Return library books", "Pick up dry cleaning"])] })
            : Card(h, {
                children: [
                  SegmentedControl(h, {
                    key: "order",
                    label: "Item order",
                    value: order,
                    options: Order.literals.map((value) => ({ value, label: value })),
                    onSelect: (next) => ListsMessage.ChangedOrder({ order: next }),
                  }),
                  ...(order === "List"
                    ? [items(groceries.map((grocery) => grocery.name))]
                    : [...byAisle].map(([aisle, group]) =>
                        h.div
                          .key(aisle)
                          .class("grid gap-2")
                          .children(
                            h.strong.class("text-label text-muted").children(aisle),
                            items(group.map((grocery) => grocery.name)),
                          ),
                      )),
                ],
              }),
      }),
    );
  },
});

export const showcase: Showcase = {
  group: "Actions",
  name: "Segmented Control",
  component: SegmentedControlShowcase,
};
