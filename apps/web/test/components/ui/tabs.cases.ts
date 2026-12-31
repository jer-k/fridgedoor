import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { SegmentedControl } from "../../../src/components/ui/segmented-control.ts";
import { Tabs } from "../../../src/components/ui/tabs.ts";
import type { Showcase } from "./showcase.ts";

const Item = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  disabled: Schema.optional(Schema.Boolean),
});

const Message = UiSchema.TaggedEnum({
  ReversedOrder: {},
  SelectedSection: { set: Schema.String, value: Schema.String },
  PickedView: { set: Schema.String, value: Schema.String },
});

const model = Schema.Struct({
  reversed: Schema.Boolean,
  chosen: Schema.Record(Schema.String, Schema.String),
});

interface Set {
  readonly key: string;
  readonly label: string;
  readonly tabs: ReadonlyArray<typeof Item.Type>;
  readonly initial?: string | undefined;
  readonly nested?: Set | undefined;
  readonly action?: boolean | undefined;
  readonly reorder?: boolean | undefined;
  readonly card?: boolean | undefined;
  readonly rtl?: boolean | undefined;
}

const text = <M>(h: Html.H<M>, content: string) => h.p.class("m-0 wrap-anywhere").children(content);

const views = ["Day", "Week", "Month"].map((value) => ({ value, label: value }));

const viewSwitch = (
  h: Html.H<typeof Message.Type>,
  chosen: Readonly<Record<string, string>>,
  set: string,
) =>
  SegmentedControl(h, {
    key: `${set}-view`,
    label: "View",
    value: chosen[`${set}-view`] ?? "Week",
    options: views,
    onSelect: (value) => Message.PickedView({ set, value }),
  });

const panelText = <M>(h: Html.H<M>, set: Set, value: string) => {
  const line = text(
    h,
    `${set.tabs.find((tab) => tab.value === value)?.label ?? value} for this household`,
  );

  return set.card === true ? Card(h, { children: [line] }) : line;
};

const example = (
  h: Html.H<typeof Message.Type>,
  state: typeof model.Type,
  set: Set,
): ReturnType<typeof Tabs<typeof Message.Type, string>> =>
  Tabs(h, {
    key: set.key,
    label: set.label,
    value: state.chosen[set.key] ?? set.initial ?? set.tabs[0]?.value ?? "",
    onSelect: (value) => Message.SelectedSection({ set: set.key, value }),
    tabs: set.reorder && state.reversed ? set.tabs.toReversed() : set.tabs,
    action:
      set.action === true
        ? viewSwitch(h, state.chosen, set.key)
        : set.reorder === true
          ? Button(h, { label: "Reverse order", onPress: Message.ReversedOrder() })
          : null,
    panel: (value) => [
      panelText(h, set, value),
      set.nested !== undefined && value === set.tabs[0]?.value
        ? example(h, state, set.nested)
        : null,
    ],
  });

export const tabsExampleProps = Schema.Struct({
  label: Schema.String,
  tabs: Schema.Array(Item),
  initial: Schema.optional(Schema.String),
  nestedLabel: Schema.optional(Schema.String),
  nestedTabs: Schema.optional(Schema.Array(Item)),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
  action: Schema.optional(Schema.Boolean),
  card: Schema.optional(Schema.Boolean),
  reorder: Schema.optional(Schema.Boolean),
});

export const TabsExample = Html.component({
  name: "TabsExample",
  props: tabsExampleProps,
  model,
  message: Message,
}).make({
  init: () => ({ chosen: {}, reversed: false }),
  update: {
    ReversedOrder: ($) => $.evolve({ reversed: !$.model.reversed }),
    SelectedSection: ($, { set, value }) =>
      $.evolve({ chosen: { ...$.model.chosen, [set]: value } }),
    PickedView: ($, { set, value }) =>
      $.evolve({ chosen: { ...$.model.chosen, [`${set}-view`]: value } }),
  },
  view: (h, state) => {
    const { rtl, reorder, label, tabs, initial, nestedLabel, nestedTabs, narrow, action, card } =
      h.props;

    return h.div
      .class("grid min-w-0 grid-cols-1 gap-5 p-4 font-sans text-body text-ink")
      .attr("dir", rtl === true ? "rtl" : "ltr")
      .children(
        h.div
          .class(
            "min-w-0",
            narrow === true
              ? "box-border w-[322px] max-w-full border border-dashed border-control"
              : "w-full",
          )
          .children(
            example(h, state, {
              key: "example",
              label,
              tabs,
              reorder,
              initial,
              action,
              card,
              nested:
                nestedTabs === undefined
                  ? undefined
                  : { key: "nested", label: nestedLabel ?? "More", tabs: nestedTabs },
            }),
          ),
      );
  },
});

const tasks = [
  { value: "board", label: "Board" },
  { value: "routine", label: "My routine" },
  { value: "streaks", label: "Streaks" },
];

const rooms = [
  "Kitchen",
  "Laundry",
  "Garden",
  "Bathrooms",
  "Bedrooms",
  "Garage",
  "Pets",
  "Errands",
].map((label) => ({ value: label.toLowerCase(), label }));

const awkward = [
  { value: "long", label: "Everything the whole household still has to do before the weekend" },
  { value: "unbroken", label: "Supercalifragilisticexpialidocioushousehold" },
  { value: "short", label: "All" },
];

export const tabsExamples = {
  three: { props: { label: "Tasks", tabs: tasks } },
  disabled: {
    props: {
      label: "Tasks",
      tabs: tasks.map((tab) => ({ ...tab, disabled: tab.value === "streaks" })),
    },
  },
  two: {
    props: {
      label: "Household lists",
      tabs: [
        { value: "groceries", label: "Groceries" },
        { value: "errands", label: "Errands" },
      ],
    },
  },
  eight: { props: { label: "Rooms", tabs: rooms, initial: "pets", narrow: true, reorder: true } },
  long: { props: { label: "Plans", tabs: awkward, initial: "unbroken", narrow: true } },
  nested: {
    props: { label: "Tasks", tabs: tasks, nestedLabel: "Rooms", nestedTabs: rooms, narrow: true },
  },
  action: { props: { label: "Tasks", tabs: tasks, action: true } },
  actionNarrow: { props: { label: "Tasks", tabs: tasks, action: true, narrow: true } },
  actionRtl: { props: { label: "Tasks", tabs: tasks, action: true, rtl: true } },
  card: { props: { label: "Tasks", tabs: tasks, card: true } },
  rtl: { props: { label: "Rooms", tabs: rooms, initial: "pets", narrow: true, rtl: true } },
} as const;

export const TabsCases = Case.make(TabsExample, tabsExamples);

const fill = <M>(h: Html.H<M>, narrow: boolean, content: View.Input<M, never>) =>
  h.div
    .class(
      "min-w-0",
      narrow ? "box-border w-[322px] max-w-full border border-dashed border-control" : "w-full",
    )
    .children(content);

const pair = tabsExamples.two.props.tabs;

const showcaseSets = {
  core: [
    ["Three tabs", { key: "three", label: "Tasks", tabs: tasks }],
    [
      "A disabled tab",
      { key: "disabled", label: "Chores", tabs: tabsExamples.disabled.props.tabs },
    ],
    ["Two tabs", { key: "two", ...tabsExamples.two.props }],
    ["Card panel", { key: "card", ...tabsExamples.card.props }],
  ],
  composition: [
    ["One control beside the tabs", { key: "action", label: "Chores", tabs: tasks, action: true }],
    [
      "Nested",
      {
        key: "outer",
        label: "Household",
        tabs: tasks,
        nested: { key: "inner", label: "Lists", tabs: pair },
      },
    ],
    [
      "One control, under the tabs in 320px",
      { key: "action-narrow", label: "Errands", tabs: tasks, action: true },
      "narrow",
    ],
    [
      "One control, right to left",
      { key: "action-rtl", label: "Tasks", tabs: tasks, action: true, rtl: true },
    ],
  ],
  overflow: [
    [
      "Eight tabs in 320px, a late one selected",
      { key: "eight", label: "Rooms", tabs: rooms, initial: "pets", reorder: true },
      "narrow",
    ],
    ["Long and unbroken labels in 320px", { key: "long", label: "Plans", tabs: awkward }, "narrow"],
    ["Right to left", { key: "rtl", ...tabsExamples.rtl.props }, "narrow"],
  ],
} as const satisfies Readonly<Record<string, ReadonlyArray<readonly [string, Set, "narrow"?]>>>;

export const TabsShowcase = Html.component({
  name: "TabsShowcase",
  model,
  message: Message,
}).make({
  init: () => ({ chosen: {}, reversed: false }),
  update: {
    ReversedOrder: ($) => $.evolve({ reversed: !$.model.reversed }),
    SelectedSection: ($, { set, value }) =>
      $.evolve({ chosen: { ...$.model.chosen, [set]: value } }),
    PickedView: ($, { set, value }) =>
      $.evolve({ chosen: { ...$.model.chosen, [`${set}-view`]: value } }),
  },
  view: (h, state) => {
    const section = (title: string, sets: ReadonlyArray<readonly [string, Set, "narrow"?]>) =>
      h.section.class("grid min-w-0 grid-cols-1 gap-3").children(
        Heading(h, { level: 3, children: [title] }),
        h.div.class("grid min-w-0 grid-cols-1 items-start gap-5 @3xl:grid-cols-2").children(
          sets.map(([caption, set, narrow]) =>
            h.div
              .key(set.key)
              .class("grid min-w-0 grid-cols-1 gap-2", set.action && !narrow ? "col-span-full" : "")
              .attr("dir", set.rtl === true ? "rtl" : "ltr")
              .children(
                h.p.class("m-0 text-caption text-muted wrap-anywhere").children(caption),
                fill(h, narrow === "narrow", example(h, state, set)),
              ),
          ),
        ),
      );

    return h.div
      .class("@container mx-auto grid w-full max-w-5xl min-w-0 grid-cols-1 gap-6")
      .children(
        section("Core states", showcaseSets.core),
        section("Composition", showcaseSets.composition),
        section("Overflow and direction", showcaseSets.overflow),
      );
  },
});

export const showcase: Showcase = { group: "Actions", name: "Tabs", component: TabsShowcase };
