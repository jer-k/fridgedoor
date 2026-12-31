import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Card } from "../../../src/components/ui/card.ts";
import {
  Chips,
  MultiChips,
  type ChipOption,
  type ChipsName,
} from "../../../src/components/ui/chips.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { calendar } from "../../../src/components/ui/icons/calendar.ts";
import { clock } from "../../../src/components/ui/icons/clock.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { List, ListRow } from "../../../src/components/ui/list-row.ts";
import type { Showcase } from "./showcase.ts";

const plain = (labels: ReadonlyArray<string>): ReadonlyArray<ChipOption<string>> =>
  labels.map((label) => ({ value: label, label }));

const person = (name: string, color: string): ChipOption<string> => ({
  value: name,
  label: name,
  avatar: { name, color },
});

const family = [
  person("Kit", "#2f6fed"),
  person("Sam", "#c2410c"),
  person("Grandma Jo", "#265640"),
];

const dotted = (name: string, color: string): ChipOption<string> => ({
  value: name,
  label: name,
  dot: color,
});

const sets = {
  dots: [
    dotted("Jules", "#fffefa"),
    dotted("Kit", "rgb(25 23 20)"),
    dotted("Robin", "var(--fd-orchard-accent)"),
  ],
  weekdays: [
    ["Mon", "Monday"],
    ["Tue", "Tuesday"],
    ["Wed", "Wednesday"],
    ["Thu", "Thursday"],
    ["Fri", "Friday"],
    ["Sat", "Saturday"],
    ["Sun", "Sunday"],
  ].map(([label = "", full]) => ({ value: label, label, accessibleLabel: full })),
  parts: plain(["Morning", "Afternoon", "Evening"]),
  icons: [
    { value: "time", label: "At a time", icon: clock },
    { value: "day", label: "Any day", icon: calendar },
  ],
  people: family,
  filter: [{ value: "Everyone", label: "Everyone" }, ...family.slice(0, 2)],
  emoji: [
    { value: "dog", label: "🐕", accessibleLabel: "Walk the dog" },
    { value: "bin", label: "🗑️", accessibleLabel: "Take out the bins" },
    { value: "plant", label: "🪴", accessibleLabel: "Water the plants" },
  ],
  twelve: [
    "Kit",
    "Sam",
    "Alex",
    "Priya",
    "Mum",
    "Dad",
    "Grandma Jo",
    "Grandpa Lou",
    "Noor",
    "Theo",
    "Ines",
    "Bartholomew",
  ].map((name, index) => person(name, index % 2 === 0 ? "#7c3aed" : "#facc15")),
  names: [
    person("Alexandra Catherine Montgomery-Featherstonehaugh of the upstairs room", "#2f6fed"),
    person("Supercalifragilisticexpialidocioushouseholdmember", "#c2410c"),
    person("J", "#265640"),
  ],
};

const setNames = [
  "weekdays",
  "parts",
  "icons",
  "people",
  "dots",
  "filter",
  "emoji",
  "twelve",
  "names",
] as const;

const chores = [
  { title: "Set the table", who: "Kit" },
  { title: "Water the plants", who: "Sam" },
  { title: "Feed the cat", who: "Kit" },
];

const Message = UiSchema.TaggedEnum({
  PickedChips: { values: Schema.Array(Schema.String) },
});

export const chipsExampleProps = Schema.Struct({
  set: Schema.Literals(setNames),
  label: Schema.String,
  values: Schema.Array(Schema.String),
  multiple: Schema.optional(Schema.Boolean),
  list: Schema.optional(Schema.Boolean),
  error: Schema.optional(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
  disabledValue: Schema.optional(Schema.String),
  refuses: Schema.optional(Schema.Boolean),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
  /** Leaves out the example padding and its live output in a gallery. */
  embedded: Schema.optional(Schema.Boolean),
  quiet: Schema.optional(Schema.Boolean),
});

export const ChipsExample = Html.component({
  name: "ChipsExample",
  props: chipsExampleProps,
  model: Schema.Struct({
    picked: Schema.NullOr(Schema.Array(Schema.String)),
    asked: Schema.Int,
  }),
  message: Message,
}).make({
  init: () => ({ picked: null, asked: 0 }),
  update: {
    PickedChips: ($, { values }) =>
      $.evolve({
        picked: $.props.refuses === true ? $.model.picked : values,
        asked: $.model.asked + 1,
      }),
  },
  view: (h, model) => {
    const { set, label, multiple, list, error, disabled, disabledValue, narrow, rtl, quiet } =
      h.props;

    const values = model.picked ?? h.props.values;

    const options = sets[set].map((option): ChipOption<string> =>
      option.value === disabledValue ? { ...option, disabled: true } : option,
    );

    const chips = (name: ChipsName): View.Child<typeof Message.Type> =>
      multiple === true
        ? MultiChips(h, {
            ...name,
            values,
            options,
            onChange: (next) => Message.PickedChips({ values: next }),
          })
        : Chips(h, {
            ...name,
            value: values[0] ?? null,
            options,
            onSelect: (next) => Message.PickedChips({ values: [next] }),
          });

    const control =
      list === true
        ? Card(h, {
            title: "Chores by person",
            headingLevel: 3,
            children: [
              chips({ label, key: "filter" }),
              List(h, {
                label: "Chores shown",
                children: chores.flatMap((chore) =>
                  values.includes("Everyone") || values.includes(chore.who)
                    ? [ListRow(h, { key: chore.title, title: chore.title, detail: chore.who })]
                    : [],
                ),
              }),
            ],
          })
        : Field(h, {
            key: "chips",
            label,
            error,
            disabled,
            kind: "group",
            control: (field) => chips({ field }),
          });

    return h.div
      .class(h.props.embedded === true ? "min-w-0" : "grid min-w-0 gap-5 p-4")
      .attr("dir", rtl === true ? "rtl" : "ltr")
      .children(
        h.div.class(narrow === true ? "w-full max-w-[320px] min-w-0" : "min-w-0").children(control),
        h.props.embedded !== true &&
          quiet !== true &&
          h.output
            .class("min-w-0 text-caption text-muted wrap-anywhere")
            .children(`Picked: ${values.join(", ") || "nothing"}. Picks: ${model.asked}`),
      );
  },
});

const weekdays = { set: "weekdays", label: "Repeats on", multiple: true } as const;

const people = { set: "people", label: "Who is it for" } as const;

export const chipsExamples = {
  weekdays: { props: { ...weekdays, values: ["Mon", "Wed", "Fri"], narrow: true } },
  parts: { props: { set: "parts", label: "Part of the day", values: ["Morning"] } },
  icons: { props: { set: "icons", label: "When", values: ["time"] } },
  person: { props: { ...people, values: ["Kit"] } },
  persons: { props: { ...people, values: ["Kit", "Grandma Jo"], multiple: true } },
  filter: {
    props: { set: "filter", label: "Whose chores", values: ["Everyone"], list: true },
  },
  dots: { props: { ...people, set: "dots", values: ["Robin"], multiple: true } },
  dotsDisabled: {
    props: {
      ...people,
      set: "dots",
      values: ["Robin"],
      multiple: true,
      disabled: true,
    },
  },
  emoji: { props: { set: "emoji", label: "Job", values: ["dog"] } },
  nothing: { props: { ...weekdays, values: [] } },
  oneDisabled: { props: { ...people, values: ["Kit"], disabledValue: "Sam" } },
  allDisabled: {
    props: { ...people, values: ["Kit", "Sam"], multiple: true, disabled: true },
  },
  invalid: { props: { ...weekdays, values: [], error: "Pick at least one day" } },
  twelve: { props: { ...people, set: "twelve", values: ["Sam", "Noor"], multiple: true } },
  names: {
    props: { ...people, set: "names", values: ["J"], multiple: true, narrow: true },
  },
  refused: { props: { ...weekdays, values: ["Mon"], refuses: true } },
  rtl: { props: { ...people, values: ["Sam"], rtl: true } },
} as const;

export const ChipsCases = Case.make(ChipsExample, chipsExamples);

export const ChipsShowcase = Html.component({
  name: "ChipsShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const show = (key: keyof typeof chipsExamples, heading: string, label: string) =>
      h.div
        .key(key)
        .class("grid min-w-0 gap-2")
        .children(
          Heading(h, { level: 3, children: [heading] }),
          ChipsExample(h, {
            key,
            props: { ...chipsExamples[key].props, label, embedded: true, narrow: key === "names" },
          }),
        );

    return h.div
      .class("@container mx-auto grid w-full min-w-0 max-w-5xl gap-6")
      .children(
        h.div
          .class("grid min-w-0 items-start gap-5 @3xl:grid-cols-2")
          .children(
            show("parts", "Single choice", "Part of the day"),
            show("icons", "With icons", "Schedule type"),
            show("emoji", "Accessible emoji", "Chore symbol"),
            show("person", "With avatars", "Primary assignee"),
            show("oneDisabled", "One choice disabled", "Available assignee"),
            show("rtl", "Right to left", "لمن هذه المهمة"),
          ),
        h.div
          .class("grid min-w-0 items-start gap-5 @3xl:grid-cols-2")
          .children(
            show("weekdays", "Multiple choices", "Repeat days"),
            show("nothing", "Nothing selected", "Optional repeat days"),
            show("invalid", "Invalid", "Required repeat days"),
            show("refused", "Refused update", "Saved repeat days"),
            show("persons", "Multiple avatars", "Shared assignees"),
            show("allDisabled", "All choices disabled", "Unavailable assignees"),
          ),
        h.div
          .class("grid min-w-0 items-start gap-5 @3xl:grid-cols-2")
          .children(
            show("dots", "Color dots", "People to include"),
            show("dotsDisabled", "Disabled color dots", "People already included"),
            show("twelve", "Many choices", "Large household"),
            show("names", "Long and unbroken names", "Long member names"),
          ),
        show("filter", "Filtering a list", "Chore owner filter"),
      );
  },
});

export const showcase: Showcase = { group: "Forms", name: "Chips", component: ChipsShowcase };
