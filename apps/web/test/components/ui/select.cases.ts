import { Schema } from "effect";
import { Component, UiSchema, type View } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { Dialog } from "../../../src/components/ui/dialog.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { Select } from "../../../src/components/ui/select.ts";
import { Sheet } from "../../../src/components/ui/sheet.ts";
import { Stack } from "../../../src/components/ui/stack.ts";
import type { Showcase } from "./showcase.ts";

const option = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  detail: Schema.optional(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
});

export const selectExampleProps = Schema.Struct({
  label: Schema.String,
  value: Schema.NullOr(Schema.String),
  options: Schema.Array(option),
  placeholder: Schema.optional(Schema.String),
  hint: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
  optional: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
  layout: Schema.optional(Schema.Literals(["pair", "dialog", "sheet", "low", "edges"])),
});

const pairedFields =
  "grid w-full max-w-xl grid-cols-[repeat(auto-fit,minmax(min(100%,9em),1fr))] gap-2";

const second = Html.ref("SecondSelect", "button");

const Message = UiSchema.TaggedEnum({
  ClickedFocusSecond: {},
  PickedChoice: { set: Schema.String, choice: Schema.String },
  Opened: { name: Schema.String },
  Closed: {},
  ToggledOptions: {},
});

type Message = typeof Message.Type;

type ExampleText = Omit<typeof selectExampleProps.Type, "narrow" | "rtl" | "layout">;

const draw = (
  h: Html.H<Message>,
  set: string,
  text: ExampleText,
  value: string | null,
): View.Node<Message> =>
  Field(h, {
    key: set,
    label: text.label,
    hint: text.hint,
    error: text.error,
    optional: text.optional,
    disabled: text.disabled,
    kind: "popup",
    control: (field) =>
      Select(h, {
        field,
        ref: set === "second" ? second : undefined,
        value,
        placeholder: text.placeholder,
        options: text.options,
        onSelect: (choice) => Message.PickedChoice({ set, choice }),
      }),
  });

/** Words that fill a dialog body, so a select can sit low in it. */
const filler = (h: Html.H<Message>) =>
  Array.from({ length: 9 }, (_, index) =>
    h.p.class("m-0").children(`Step ${index + 1}: clear the counter and wipe it down.`),
  );

const inDialog = (
  h: Html.H<Message>,
  open: boolean,
  name: string,
  title: string,
  children: ReadonlyArray<View.Input<Message, never>>,
) =>
  Dialog(h, {
    id: `select-${name}`,
    open,
    title,
    onOpen: Message.Opened({ name }),
    onClose: Message.Closed(),
    trigger: (part) => Button(h, { label: title, part }),
    children,
    actions: (close) => [Button(h, { label: "Done", variant: "primary", part: close })],
  });

const inSheet = (
  h: Html.H<Message>,
  open: boolean,
  name: string,
  title: string,
  children: ReadonlyArray<View.Input<Message, never>>,
) =>
  Sheet(h, {
    id: `select-${name}`,
    open,
    title,
    onOpen: Message.Opened({ name }),
    onClose: Message.Closed(),
    trigger: (part) => Button(h, { label: title, part }),
    children,
  });

export const SelectExample = Html.component({
  name: "SelectExample",
  props: selectExampleProps,
  model: Schema.Struct({
    picked: Schema.Record(Schema.String, Schema.String),
    asked: Schema.Int,
    open: Schema.NullOr(Schema.String),
    dropped: Schema.Boolean,
  }),
  message: Message,
}).make({
  init: () => ({ picked: {}, asked: 0, open: null, dropped: false }),
  update: {
    PickedChoice: ($, { set, choice }) =>
      $.evolve({ picked: { ...$.model.picked, [set]: choice }, asked: $.model.asked + 1 }),
    Opened: ($, { name }) => $.evolve({ open: name }),
    Closed: ($) => $.evolve({ open: null }),
    ClickedFocusSecond: ($) => $.run(HtmlCommand.focus(second, () => Component.noop)),
    ToggledOptions: ($) => $.evolve({ dropped: !$.model.dropped }),
  },
  view: (h, { picked, asked, open, dropped }) => {
    const layout = h.props.layout;
    const value = picked.example ?? h.props.value;

    const text: ExampleText = dropped
      ? { ...h.props, options: h.props.options.filter((item) => item.value !== value) }
      : h.props;

    const one = (set: string, label = text.label) =>
      draw(h, set, { ...text, label }, picked[set] ?? h.props.value);

    const body = () => {
      if (layout === "pair") {
        return h.div
          .class(pairedFields)
          .children(
            h.div.class("min-w-0").children(one("example")),
            h.div.class("min-w-0").children(one("second", "Then")),
          );
      }

      if (layout === "dialog" || layout === "low") {
        return inDialog(h, open === "example", "example", "Edit chore", [
          ...(layout === "low" ? filler(h) : []),
          one("example"),
        ]);
      }

      if (layout === "sheet") {
        return inSheet(h, open === "example", "example", "Chore details", [one("example")]);
      }

      if (layout === "edges") {
        const places = {
          topStart: "top-0 start-0",
          topEnd: "top-0 end-0",
          bottomStart: "bottom-0 start-0",
          bottomEnd: "bottom-0 end-0",
        } as const;

        const corner = (set: string, place: keyof typeof places) =>
          h.div.key(set).class("fixed w-52 max-w-[48%]", places[place]).children(one(set, set));

        return h.div.children(
          corner("Top start", "topStart"),
          corner("Top end", "topEnd"),
          corner("Bottom start", "bottomStart"),
          corner("Bottom end", "bottomEnd"),
        );
      }

      return h.div.class(h.props.narrow === true ? "max-w-80" : "").children(one("example"));
    };

    const result = h.output(
      layout === "edges" ? `Picks: ${asked}` : `Chosen: ${value ?? "nothing"}. Picks: ${asked}`,
    );

    return h.div
      .class("grid min-w-0 grid-cols-1 gap-5 p-4", layout === "edges" && "min-h-80 content-center")
      .attr("dir", h.props.rtl === true ? "rtl" : "ltr")
      .on("keydown", ({ key }) => (key === "F2" ? Message.ToggledOptions() : undefined))
      .children(
        layout === "pair"
          ? Stack(h, {
              children: [
                body(),
                h.div.children(
                  Button(h, {
                    label: "Focus second select",
                    disabled: text.disabled,
                    onPress: Message.ClickedFocusSecond(),
                  }),
                ),
                result,
              ],
            })
          : [body(), result],
      );
  },
});

const repeats = [
  { value: "once", label: "Does not repeat" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Every week" },
  { value: "monthly", label: "Every month" },
  { value: "yearly", label: "Every year" },
];

const owners = [
  { value: "", label: "No owner" },
  { value: "kit", label: "Kit" },
  { value: "noor", label: "Noor" },
];

const rewards = [
  { value: "park", label: "Trip to the park", detail: "5 stars" },
  { value: "film", label: "Film night", detail: "12 stars" },
  { value: "cake", label: "Bake a cake", detail: "20 stars · Need 8 more", disabled: true },
];

const long = [
  {
    value: "rota",
    label: "Take turns, starting with whoever did it longest ago",
    detail: "The wall keeps the order and skips anyone who is away that week",
  },
  { value: "word", label: "Supercalifragilisticexpialidocioushouseholdrota" },
  { value: "short", label: "Anyone" },
];

const hebrew = [
  { value: "week", label: "כל שבוע" },
  { value: "month", label: "פעם בחודש, ביום ראשון הראשון של החודש", detail: "יום ראשון" },
  { value: "none", label: "לא חוזר" },
];

const thirty = Array.from({ length: 30 }, (_, index) => ({
  value: `day-${index + 1}`,
  label: `Day ${index + 1}`,
}));

const zones = Intl.supportedValuesOf("timeZone").map((zone) => ({ value: zone, label: zone }));

const repeat = { label: "Repeat", value: "weekly", options: repeats };

export const selectExamples = {
  picked: { props: repeat },
  placeholder: { props: { ...repeat, value: null } },
  chooser: {
    props: { label: "Goal", value: null, placeholder: "Choose a reward", options: rewards },
  },
  hint: { props: { ...repeat, hint: "Counted from the first day" } },
  invalid: { props: { ...repeat, value: null, error: "Choose how often it repeats" } },
  disabled: { props: { ...repeat, disabled: true } },
  optional: { props: { label: "Owner", value: "", options: owners, optional: true } },
  oneDisabled: { props: { label: "Goal", value: "park", options: rewards } },
  disabledPicked: { props: { label: "Goal", value: "cake", options: rewards } },
  gone: { props: { label: "Goal", value: "swim", options: rewards } },
  long: { props: { label: "How turns work", value: "rota", options: long, narrow: true } },
  unbroken: { props: { label: "Rota name", value: "word", options: long, narrow: true } },
  rtl: { props: { label: "Repeat", value: "month", options: hebrew, rtl: true, narrow: true } },
  thirty: { props: { label: "Day of the month", value: "day-22", options: thirty } },
  empty: { props: { label: "Shopping list", value: null, options: [] } },
  pair: { props: { ...repeat, layout: "pair" as const } },
  dialog: { props: { ...repeat, layout: "dialog" as const } },
  sheet: { props: { ...repeat, layout: "sheet" as const } },
  low: { props: { ...repeat, layout: "low" as const } },
  edges: { props: { ...repeat, layout: "edges" as const } },
  timeZones: { props: { label: "Time zone", value: "Europe/London", options: zones } },
} as const;

export const SelectCases = Case.make(SelectExample, selectExamples);

export const SelectShowcase = Html.component({
  name: "SelectShowcase",
  model: Schema.Struct({
    picks: Schema.Record(Schema.String, Schema.String),
    open: Schema.NullOr(Schema.String),
  }),
  message: Message,
}).make({
  init: () => ({ picks: {}, open: null }),
  update: {
    PickedChoice: ($, { set, choice }) => $.evolve({ picks: { ...$.model.picks, [set]: choice } }),
    Opened: ($, { name }) => $.evolve({ open: name }),
    Closed: ($) => $.evolve({ open: null }),
    ClickedFocusSecond: ($) => $.model,
    ToggledOptions: ($) => $.model,
  },
  view: (h, { picks, open }) => {
    const set = (name: string, text: ExampleText, wide = false) =>
      h.div
        .key(name)
        .class(wide ? "w-full max-w-160" : "w-full max-w-80")
        .children(draw(h, name, text, picks[name] ?? text.value));

    const sample = (title: string, ...examples: ReadonlyArray<View.Input<Message, never>>) =>
      h.div
        .class(
          "grid min-w-0 grid-cols-1 gap-3 rounded-control border border-solid border-line bg-surface p-4",
        )
        .children(h.p.class("m-0 text-caption text-muted").children(title), ...examples);

    const wideSample = (title: string, ...examples: ReadonlyArray<View.Input<Message, never>>) =>
      sample(title, ...examples).class("col-span-full");

    const section = (title: string, ...examples: ReadonlyArray<View.Input<Message, never>>) =>
      h.section
        .class("grid min-w-0 grid-cols-1 gap-3")
        .children(
          Heading(h, { level: 2, size: "subtitle", children: [title] }),
          h.div
            .class(
              "grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] items-start gap-4",
            )
            .children(...examples),
        );

    const { picked, placeholder, chooser, hint, invalid, disabled, optional, oneDisabled } =
      selectExamples;

    const {
      disabledPicked,
      gone,
      long,
      unbroken,
      rtl,
      thirty: month,
      empty,
      timeZones,
    } = selectExamples;

    return h.div.class("mx-auto grid w-full min-w-0 max-w-5xl grid-cols-1 gap-6").children(
      section(
        "Values and guidance",
        sample("Picked", set("picked", picked.props)),
        sample("Nothing picked", set("placeholder", placeholder.props)),
        sample("Reward details", set("chooser", chooser.props)),
        sample("Hint", set("hint", hint.props)),
        sample("Validation error", set("invalid", invalid.props)),
        sample("Optional owner", set("optional", optional.props)),
      ),
      section(
        "Availability",
        sample("Disabled", set("disabled", disabled.props)),
        sample("Disabled option", set("one-disabled", oneDisabled.props)),
        sample("Disabled picked value", set("disabled-picked", disabledPicked.props)),
        sample("Missing picked value", set("gone", gone.props)),
        sample("No options", set("empty", empty.props)),
      ),
      section(
        "Content and direction",
        sample("Long labels", set("long", long.props)),
        sample("Unbroken word", set("word", unbroken.props)),
        sample(
          "Right to left",
          h.div
            .class("w-full")
            .attr("dir", "rtl")
            .children(set("rtl", { ...rtl.props, label: "חזרה" })),
        ),
        sample("Thirty options", set("thirty", month.props)),
        sample("Time zones", set("time-zones", timeZones.props)),
        wideSample("Wide field", set("wide", { ...picked.props, label: "Every" }, true)),
      ),
      section(
        "In context",
        sample(
          "Side by side",
          h.div
            .class(pairedFields)
            .children(
              h.div.class("min-w-0").children(set("first", { ...picked.props, label: "First" })),
              h.div.class("min-w-0").children(set("then", { ...placeholder.props, label: "Then" })),
            ),
        ),
        sample(
          "Inside a card",
          Card(h, {
            title: "Bin night",
            headingLevel: 3,
            children: [set("card", { ...picked.props, label: "Bins go out" })],
          }),
        ),
        sample(
          "Dialog and sheet",
          h.div
            .class("flex flex-wrap gap-3")
            .children(
              inDialog(h, open === "dialog", "dialog", "Edit bin night", [
                set("dialog", { ...picked.props, label: "Bin repeat" }),
              ]),
              inSheet(h, open === "sheet", "sheet", "Bin night details", [
                set("sheet", { ...picked.props, label: "Sheet repeat" }),
              ]),
              inDialog(h, open === "low", "low", "Kitchen reset", [
                ...filler(h),
                set("low", { ...month.props, label: "Reset day" }),
              ]),
            ),
        ),
      ),
    );
  },
});

export const showcase: Showcase = {
  group: "Forms",
  name: "Select",
  component: SelectShowcase,
};
