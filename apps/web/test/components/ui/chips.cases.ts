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
import { List, ListRow } from "../../../src/components/ui/list-row.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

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
    dotted("Jules", "#3978a8"),
    dotted("Kit", "rgb(188 93 71)"),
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

const exampleProps = Schema.Struct({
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
  quiet: Schema.optional(Schema.Boolean),
});

export const ChipsExample = Html.component({
  name: "ChipsExample",
  props: exampleProps,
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
      .class("fd-showcase")
      .style({ padding: "0.25rem" })
      .attr("dir", rtl === true ? "rtl" : "ltr")
      .children(
        h.div.class(narrow === true ? "fd-showcase-narrow" : "").children(control),
        quiet !== true &&
          h.output(`Picked: ${values.join(", ") || "nothing"}. Picks: ${model.asked}`),
      );
  },
});

const weekdays = { set: "weekdays", label: "Repeats on", multiple: true } as const;

const people = { set: "people", label: "Who is it for" } as const;

/** Chips props for the workbench, the story and tests. */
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

/** Chips states as cases. */
export const ChipsCases = Case.make(ChipsExample, chipsExamples);

/** Every variant and state of Chips, for the library overview. */
export const ChipsShowcase = Html.component({
  name: "ChipsShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const show = (key: keyof typeof chipsExamples) =>
      h.div
        .key(key)
        .class("fd-showcase-row")
        .children(ChipsExample(h, { key, props: { ...chipsExamples[key].props, quiet: true } }));

    return h.div
      .class("fd-showcase")
      .children(
        ShowcaseRow(h, "Pick several, in 320px", show("weekdays")),
        ShowcaseRow(h, "Pick one", show("parts"), show("icons"), show("emoji")),
        ShowcaseRow(h, "People", show("person"), show("persons"), show("twelve")),
        ShowcaseRow(h, "People as color dots", show("dots"), show("dotsDisabled")),
        ShowcaseRow(h, "A filter above a list", show("filter")),
        ShowcaseRow(
          h,
          "Empty, disabled and invalid",
          show("nothing"),
          show("oneDisabled"),
          show("allDisabled"),
          show("invalid"),
        ),
        ShowcaseRow(h, "Long, unbroken and short names in 320px", show("names")),
        ShowcaseRow(h, "Refuses every pick", show("refused")),
        ShowcaseRow(h, "Right to left", show("rtl")),
      );
  },
});

/** Chips' entry in the library overview. */
export const showcase: Showcase = { group: "Forms", name: "Chips", component: ChipsShowcase };
