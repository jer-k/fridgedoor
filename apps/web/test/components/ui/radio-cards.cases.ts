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
import type { Showcase } from "./showcase.ts";

const icons = { calendar, check, clock } satisfies Record<string, IconGlyph>;

const option = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  detail: Schema.optional(Schema.String),
  icon: Schema.optional(Schema.Literals(["calendar", "check", "clock"])),
  disabled: Schema.optional(Schema.Boolean),
});

export const exampleProps = Schema.Struct({
  label: Schema.String,
  value: Schema.NullOr(Schema.String),
  options: Schema.Array(option),
  hint: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
  refuses: Schema.optional(Schema.String),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
  inCard: Schema.optional(Schema.Boolean),
});

const Message = UiSchema.TaggedEnum({
  PickedChoice: { set: Schema.String, choice: Schema.String },
});

type Message = typeof Message.Type;

const draw = (
  h: Html.H<Message>,
  set: string,
  text: typeof exampleProps.Type,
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

const renderChoice = (
  h: Html.H<Message>,
  key: string,
  props: typeof exampleProps.Type,
  value: string | null,
) => {
  const group = draw(h, key, props, value);

  return h.div
    .class("grid min-w-0 grid-cols-1", props.narrow === true && "max-w-xs")
    .attr("dir", props.rtl === true ? "rtl" : "ltr")
    .children(
      props.inCard ? Card(h, { title: "Chore setup", headingLevel: 3, children: [group] }) : group,
    );
};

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
      .class("grid min-w-0 grid-cols-1 gap-3")
      .children(
        renderChoice(h, "example", h.props, value),
        h.output
          .class("min-w-0 text-caption text-muted wrap-anywhere")
          .children(`Chosen: ${value ?? "nothing"}. Picks: ${asked}`),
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

export const radioCardsExamples = {
  three: { props: whoProps },
  card: { props: { ...whoProps, inCard: true, label: "Who does the bins" } },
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
  rtl: { props: { ...whoProps, label: "Who waters the plants", rtl: true } },
} as const;

export const RadioCardsCases = Case.make(RadioCardsExample, radioCardsExamples);

export const RadioCardsShowcase = Html.component({
  name: "RadioCardsShowcase",
  model: Schema.Struct({ picks: Schema.Record(Schema.String, Schema.String) }),
  message: Message,
}).make({
  init: () => ({ picks: {} }),
  update: {
    PickedChoice: ($, { set, choice }) =>
      $.evolve({
        picks:
          set === "refused" && choice === radioCardsExamples.refused.props.refuses
            ? $.model.picks
            : { ...$.model.picks, [set]: choice },
      }),
  },
  view: (h, { picks }) => {
    const sample = (key: keyof typeof radioCardsExamples, title: string) =>
      h.article
        .key(key)
        .class("grid min-w-0 grid-cols-1 content-start gap-3")
        .children(
          h.p.class("m-0 font-sans text-body font-semibold text-ink wrap-anywhere").children(title),
          renderChoice(
            h,
            key,
            radioCardsExamples[key].props,
            picks[key] ?? radioCardsExamples[key].props.value,
          ),
        );

    return h.div
      .class(
        "mx-auto grid w-full max-w-7xl min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,28rem),1fr))] gap-6",
      )
      .children(
        sample("three", "With details"),
        sample("two", "Two choices"),
        sample("plain", "Labels only"),
        sample("icons", "With icons"),
        sample("card", "Inside a card"),
        sample("unpicked", "No selection"),
        sample("oneDisabled", "One disabled option"),
        sample("disabled", "Disabled group"),
        sample("invalid", "Validation error"),
        sample("long", "Long labels"),
        sample("unbroken", "Unbroken text"),
        sample("six", "Six choices"),
        sample("people", "Mixed scripts"),
        sample("refused", "Refused update"),
        sample("rtl", "Right to left"),
      );
  },
});

export const showcase: Showcase = {
  group: "Forms",
  name: "Radio Cards",
  component: RadioCardsShowcase,
};
