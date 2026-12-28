import { Schema } from "effect";
import { Component, UiSchema, type View } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { Dialog } from "../../../src/components/ui/dialog.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { Select } from "../../../src/components/ui/select.ts";
import { Sheet } from "../../../src/components/ui/sheet.ts";
import { Stack } from "../../../src/components/ui/stack.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const option = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  detail: Schema.optional(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
});

const exampleProps = Schema.Struct({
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

const second = Html.ref("SecondSelect", "button");

const Message = UiSchema.TaggedEnum({
  ClickedFocusSecond: {},
  PickedChoice: { set: Schema.String, choice: Schema.String },
  Opened: { name: Schema.String },
  Closed: {},
  ToggledOptions: {},
});

type Message = typeof Message.Type;

type ExampleText = Omit<typeof exampleProps.Type, "narrow" | "rtl" | "layout">;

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
    h.p.style({ margin: "0" }).children(`Step ${index + 1}: clear the counter and wipe it down.`),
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
  props: exampleProps,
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
          .style({ display: "flex", gap: "0.5rem", maxInlineSize: "20rem" })
          .children(
            h.div.style({ flex: "1", minInlineSize: "0" }).children(one("example")),
            h.div.style({ flex: "1", minInlineSize: "0" }).children(one("second", "Then")),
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
        const corner = (set: string, place: Record<string, string>) =>
          h.div
            .key(set)
            .style({ position: "fixed", inlineSize: "9rem", ...place })
            .children(one(set, set));

        return h.div.children(
          corner("Top start", { top: "0", insetInlineStart: "0" }),
          corner("Top end", { top: "0", insetInlineEnd: "0" }),
          corner("Bottom start", { bottom: "0", insetInlineStart: "0" }),
          corner("Bottom end", { bottom: "0", insetInlineEnd: "0" }),
        );
      }

      return h.div
        .style({ maxInlineSize: h.props.narrow === true ? "20rem" : "none" })
        .children(one("example"));
    };

    const result = h.output(`Chosen: ${value ?? "nothing"}. Picks: ${asked}`);

    return h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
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
  { value: "cake", label: "Bake a cake", detail: "20 stars", disabled: true },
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

/** Select props for the workbench, the story and tests. */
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

/** Select states as cases. */
export const SelectCases = Case.make(SelectExample, selectExamples);

/** Every variant and state of Select, for the library overview. */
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
    const set = (name: string, text: ExampleText, width = "20rem") =>
      h.div
        .key(name)
        .style({ inlineSize: "100%", maxInlineSize: width })
        .children(draw(h, name, text, picks[name] ?? text.value));

    const { picked, placeholder, chooser, hint, invalid, disabled, optional, oneDisabled } =
      selectExamples;

    const { disabledPicked, gone, long, unbroken, rtl, thirty: month, empty } = selectExamples;

    return h.div.class("fd-showcase").children(
      ShowcaseRow(h, "Picked", set("picked", picked.props)),
      ShowcaseRow(h, "Nothing picked", set("placeholder", placeholder.props)),
      ShowcaseRow(h, "Own placeholder, with detail", set("chooser", chooser.props)),
      ShowcaseRow(h, "Hint", set("hint", hint.props)),
      ShowcaseRow(h, "Invalid", set("invalid", invalid.props)),
      ShowcaseRow(h, "Disabled", set("disabled", disabled.props)),
      ShowcaseRow(h, "Optional, with a choice of none", set("optional", optional.props)),
      ShowcaseRow(h, "One option disabled", set("one-disabled", oneDisabled.props)),
      ShowcaseRow(h, "Picked option disabled", set("disabled-picked", disabledPicked.props)),
      ShowcaseRow(h, "Picked option gone", set("gone", gone.props)),
      ShowcaseRow(h, "Long and unbroken", set("long", long.props), set("word", unbroken.props)),
      ShowcaseRow(
        h,
        "Right to left",
        h.div
          .attr("dir", "rtl")
          .style({ inlineSize: "100%" })
          .children(set("rtl", { ...rtl.props, label: "חזרה" })),
      ),
      ShowcaseRow(h, "Thirty options", set("thirty", month.props)),
      ShowcaseRow(h, "No options", set("empty", empty.props)),
      ShowcaseRow(
        h,
        "Wider than the list",
        set("wide", { ...picked.props, label: "Every" }, "40rem"),
      ),
      ShowcaseRow(
        h,
        "Two side by side",
        h.div
          .style({ display: "flex", gap: "0.5rem", inlineSize: "100%", maxInlineSize: "20rem" })
          .children(
            h.div
              .style({ flex: "1", minInlineSize: "0" })
              .children(set("first", { ...picked.props, label: "First" })),
            h.div
              .style({ flex: "1", minInlineSize: "0" })
              .children(set("then", { ...placeholder.props, label: "Then" })),
          ),
      ),
      ShowcaseRow(
        h,
        "Inside a card",
        Card(h, {
          title: "Bin night",
          headingLevel: 3,
          children: [set("card", { ...picked.props, label: "Bins go out" })],
        }),
      ),
      ShowcaseRow(
        h,
        "In a dialog and a sheet",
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
    );
  },
});

/** Select's entry in the library overview. */
export const showcase: Showcase = {
  group: "Forms",
  name: "Select",
  component: SelectShowcase,
};
