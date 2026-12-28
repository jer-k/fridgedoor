import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { SegmentedControl } from "../../../src/components/ui/segmented-control.ts";
import { Tabs } from "../../../src/components/ui/tabs.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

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
}

const text = <M>(h: Html.H<M>, content: string) =>
  h.p.style({ margin: "0", overflowWrap: "anywhere" }).children(content);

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

export const TabsExample = Html.component({
  name: "TabsExample",
  props: Schema.Struct({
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
  }),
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
    const { rtl, reorder } = h.props;

    const { label, tabs, initial, nestedLabel, nestedTabs, narrow, action, card } =
      reorder === true ? { ...h.props, ...tabsExamples.eight.props } : h.props;

    return h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .attr("dir", rtl === true ? "rtl" : "ltr")
      .children(
        h.div.class(narrow === true ? "fd-showcase-narrow" : "").children(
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

/** Tabs props for the workbench, the story and tests. */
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
      label: "Grocery list",
      tabs: [
        { value: "list", label: "List" },
        { value: "aisles", label: "Aisles" },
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

/** Tabs states as cases. */
export const TabsCases = Case.make(TabsExample, tabsExamples);

const fill = <M>(h: Html.H<M>, narrow: boolean, content: View.Input<M, never>) =>
  h.div
    .class(narrow ? "fd-showcase-narrow" : "")
    .style(narrow ? {} : { inlineSize: "100%", minInlineSize: "0" })
    .children(content);

const pair = [
  { value: "list", label: "List" },
  { value: "aisles", label: "Aisles" },
];

const showcaseSets: ReadonlyArray<readonly [string, Set, "narrow"?]> = [
  ["Three tabs", { key: "three", label: "Tasks", tabs: tasks }],
  ["A disabled tab", { key: "disabled", label: "Chores", tabs: tabsExamples.disabled.props.tabs }],
  ["Two tabs", { key: "two", label: "Grocery list", tabs: pair }],
  [
    "Nested",
    {
      key: "outer",
      label: "Household",
      tabs: tasks,
      nested: { key: "inner", label: "Lists", tabs: pair },
    },
  ],
  ["One control beside the tabs", { key: "action", label: "Chores", tabs: tasks, action: true }],
  [
    "One control, under the tabs in 320px",
    { key: "action-narrow", label: "Errands", tabs: tasks, action: true },
    "narrow",
  ],
  [
    "Eight tabs in 320px, a late one selected",
    { key: "eight", label: "Rooms", tabs: rooms, initial: "pets", reorder: true },
    "narrow",
  ],
  ["Long and unbroken labels in 320px", { key: "long", label: "Plans", tabs: awkward }, "narrow"],
];

/** Every state of Tabs, for the library overview. */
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
  view: (h, state) =>
    h.div
      .class("fd-showcase")
      .children(
        showcaseSets.map(([title, set, narrow]) =>
          ShowcaseRow(h, title, fill(h, narrow === "narrow", example(h, state, set))),
        ),
      ),
});

/** Tabs' entry in the library overview. */
export const showcase: Showcase = { group: "Actions", name: "Tabs", component: TabsShowcase };
