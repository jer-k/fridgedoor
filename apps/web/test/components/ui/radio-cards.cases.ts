import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Card } from "../../../src/components/ui/card.ts";
import { Field } from "../../../src/components/ui/field.ts";
import type { IconGlyph } from "../../../src/components/ui/icon.ts";
import { calendar } from "../../../src/components/ui/icons/calendar.ts";
import { check } from "../../../src/components/ui/icons/check.ts";
import { clock } from "../../../src/components/ui/icons/clock.ts";
import { RadioCards } from "../../../src/components/ui/radio-cards.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const icons = { calendar, check, clock } satisfies Record<string, IconGlyph>;

const option = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  detail: Schema.optional(Schema.String),
  icon: Schema.optional(Schema.Literals(["calendar", "check", "clock"])),
  disabled: Schema.optional(Schema.Boolean),
});

const exampleProps = Schema.Struct({
  label: Schema.String,
  value: Schema.NullOr(Schema.String),
  options: Schema.Array(option),
  hint: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
  refuses: Schema.optional(Schema.String),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
});

const Message = UiSchema.TaggedEnum({
  PickedChoice: { set: Schema.String, choice: Schema.String },
});

type Message = typeof Message.Type;

type ExampleText = Omit<typeof exampleProps.Type, "refuses" | "narrow" | "rtl">;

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
    disabled: text.disabled,
    kind: "group",
    control: (field) =>
      RadioCards(h, {
        field,
        value,
        options: text.options.map((item) => ({
          ...item,
          icon: item.icon === undefined ? undefined : icons[item.icon],
        })),
        onSelect: (choice) => Message.PickedChoice({ set, choice }),
      }),
  });

export const RadioCardsExample = Html.component({
  name: "RadioCardsExample",
  props: exampleProps,
  model: Schema.Struct({ picked: Schema.NullOr(Schema.String), asked: Schema.Int }),
  message: Message,
}).make({
  init: () => ({ picked: null, asked: 0 }),
  update: {
    PickedChoice: ($, { choice }) =>
      $.evolve({
        picked: choice === $.props.refuses ? $.model.picked : choice,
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
        h.div
          .style({ maxInlineSize: h.props.narrow === true ? "20rem" : "none" })
          .children(draw(h, "example", h.props, value)),
        h.output(`Chosen: ${value ?? "nothing"}. Picks: ${asked}`),
      );
  },
});

const who = [
  { value: "anyone", label: "Anyone", detail: "The first person to tick it gets the credit" },
  { value: "everyone", label: "Everyone", detail: "Each person ticks it off" },
  { value: "turns", label: "Take turns", detail: "It moves to the next person each time" },
];

const list = [
  { value: "one", label: "One list", detail: "Everything together" },
  { value: "aisle", label: "By aisle", detail: "Grouped as the shop is laid out" },
];

const schedule = [
  { value: "once", label: "Once", icon: "check" as const },
  { value: "weekly", label: "Every week", icon: "calendar" as const },
  { value: "after", label: "After it's done", icon: "clock" as const },
];

const colors = [
  { value: "system", label: "Match device" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const long = [
  {
    value: "rota",
    label: "Take turns, starting with whoever did it longest ago",
    detail:
      "The wall keeps the order, skips anyone who is away that week, and moves on once it is done",
  },
  { value: "anyone", label: "Anyone at all", detail: "No turns" },
];

const unbroken = [
  {
    value: "long",
    label: "Supercalifragilisticexpialidocioushouseholdrota",
    detail: "Antidisestablishmentarianismhouseholdexplanationwithoutspaces",
  },
  { value: "short", label: "Anyone" },
];

const six = [
  { value: "sun", label: "Sunrise", detail: "Warm and pale" },
  { value: "sea", label: "Seaside" },
  { value: "wood", label: "Woodland" },
  { value: "berry", label: "Berry" },
  { value: "slate", label: "Slate" },
  { value: "plain", label: "Plain" },
];

const people = [
  { value: "kit", label: "Kit" },
  { value: "noor", label: "نور الهدى", detail: "Takes the bins out on Monday" },
  { value: "max", label: "Maximiliana Featherstonehaugh" },
];

const whoProps = { label: "Who completes it", value: "anyone", options: who };

/** RadioCards props for the workbench, the story and tests. */
export const radioCardsExamples = {
  three: { props: whoProps },
  two: { props: { label: "Grocery layout", value: "one", options: list } },
  plain: { props: { label: "Display colors", value: "system", options: colors } },
  icons: { props: { label: "Chore schedule", value: "weekly", options: schedule } },
  unpicked: {
    props: { ...whoProps, value: null, hint: "Choose one to save the chore" },
  },
  oneDisabled: {
    props: {
      ...whoProps,
      options: who.map((item) => ({ ...item, disabled: item.value === "turns" })),
    },
  },
  disabled: { props: { ...whoProps, hint: "Set on the chore's first day", disabled: true } },
  invalid: {
    props: { ...whoProps, value: null, error: "Choose who completes it" },
  },
  long: { props: { label: "How turns work", value: "rota", options: long, narrow: true } },
  unbroken: { props: { label: "Rota name", value: "long", options: unbroken, narrow: true } },
  six: { props: { label: "Wall theme", value: "sea", options: six } },
  people: { props: { label: "Who is cooking", value: "kit", options: people } },
  refused: { props: { ...whoProps, refuses: "turns" } },
  rtl: { props: { ...whoProps, rtl: true } },
} as const;

/** RadioCards states as cases. */
export const RadioCardsCases = Case.make(RadioCardsExample, radioCardsExamples);

/** Every variant and state of RadioCards, for the library overview. */
export const RadioCardsShowcase = Html.component({
  name: "RadioCardsShowcase",
  model: Schema.Struct({ picks: Schema.Record(Schema.String, Schema.String) }),
  message: Message,
}).make({
  init: () => ({ picks: {} }),
  update: {
    PickedChoice: ($, { set, choice }) =>
      $.evolve({
        picks: set === "refused" ? $.model.picks : { ...$.model.picks, [set]: choice },
      }),
  },
  view: (h, { picks }) => {
    const set = (name: string, text: ExampleText, narrow = false) =>
      h.div
        .key(name)
        .style({ inlineSize: "100%", maxInlineSize: narrow ? "20rem" : "none" })
        .children(draw(h, name, text, picks[name] ?? text.value));

    const { three, two, plain, icons, unpicked, oneDisabled, disabled, invalid } =
      radioCardsExamples;

    const { long, unbroken, six, people, refused, rtl } = radioCardsExamples;

    return h.div.class("fd-showcase").children(
      ShowcaseRow(h, "With a line of detail", set("three", three.props)),
      ShowcaseRow(h, "Two choices", set("two", two.props)),
      ShowcaseRow(h, "Without detail", set("plain", plain.props)),
      ShowcaseRow(h, "With icons", set("icons", icons.props)),
      ShowcaseRow(
        h,
        "Inside a card",
        Card(h, {
          title: "Chore setup",
          headingLevel: 3,
          children: [set("card", { ...three.props, label: "Who does the bins" })],
        }),
      ),
      ShowcaseRow(h, "Nothing picked yet", set("unpicked", unpicked.props)),
      ShowcaseRow(h, "One choice disabled", set("one-disabled", oneDisabled.props)),
      ShowcaseRow(h, "All disabled", set("disabled", disabled.props)),
      ShowcaseRow(h, "Invalid", set("invalid", invalid.props)),
      ShowcaseRow(
        h,
        "Long and unbroken text in 320px",
        set("long", long.props, true),
        set("unbroken", unbroken.props, true),
      ),
      ShowcaseRow(h, "Six choices", set("six", six.props)),
      ShowcaseRow(h, "People's names", set("people", people.props)),
      ShowcaseRow(h, "Refuses the last choice", set("refused", refused.props)),
      ShowcaseRow(
        h,
        "Right to left",
        h.div
          .attr("dir", "rtl")
          .style({ inlineSize: "100%" })
          .children(set("rtl", { ...rtl.props, label: "Who waters the plants" })),
      ),
    );
  },
});

/** RadioCards' entry in the library overview. */
export const showcase: Showcase = {
  group: "Forms",
  name: "Radio cards",
  component: RadioCardsShowcase,
};
