import { Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { pencil } from "../../../src/components/ui/icons/pencil.ts";
import type { Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({ PressedAction: {}, PressedFocusTitle: {} });

const Title = Html.ref("CardTitle", "h2");

const cardProps = Schema.Struct({
  title: Schema.optional(Schema.String),
  density: Schema.optional(Schema.Literals(["standard", "compact"])),
  headingLevel: Schema.optional(Schema.Literals([2, 3, 4, 5, 6])),
  action: Schema.optional(Schema.String),
  iconOnly: Schema.optional(Schema.Boolean),
  focusTitle: Schema.optional(Schema.Boolean),
  items: Schema.optional(Schema.Array(Schema.String)),
  narrow: Schema.optional(Schema.Boolean),
});

const chores = ["Pack school bag", "Set the table", "Feed the cat"];

const tonight = { title: "Tonight", items: chores };

const longTitle = "Everything we still need to do before Grandma and Grandpa arrive";

const unbrokenTitle = "Supercalifragilisticexpialidocioushouseholdchorerota";

export const cardExamples = {
  gallery: { props: { gallery: true } },
  titled: { props: tonight },
  untitled: { props: { items: chores } },
  action: { props: { ...tonight, action: "Edit" } },
  iconOnly: { props: { ...tonight, action: "Edit chores", iconOnly: true } },
  compact: { props: { ...tonight, density: "compact" } },
  focus: { props: { ...tonight, headingLevel: 3, action: "Focus title", focusTitle: true } },
  nested: { props: { ...tonight, headingLevel: 3 } },
  long: { props: { title: longTitle, action: "Edit", items: chores, narrow: true } },
  unbroken: {
    props: { title: unbrokenTitle, action: "Edit", items: [unbrokenTitle], narrow: true },
  },
  wideAction: {
    props: { ...tonight, action: "Add something to tonight’s list", narrow: true },
  },
} as const;

const exampleCard = (
  h: Html.H<typeof Message.Type>,
  { title, density, headingLevel, action, iconOnly, focusTitle, items = [] }: typeof cardProps.Type,
) => {
  const children = items.map((item) => h.p.class("m-0").children(item));

  if (!title?.trim()) return Card(h, { children, density });

  const onPress = focusTitle ? Message.PressedFocusTitle() : Message.PressedAction();

  return Card(h, {
    title,
    density,
    headingLevel,
    titleRef: focusTitle ? Title : undefined,
    action: action
      ? iconOnly
        ? Button(h, { label: action, variant: "quiet", iconOnly: true, icon: pencil, onPress })
        : Button(h, { label: action, variant: "quiet", onPress })
      : undefined,
    children,
  });
};

const gallery = (
  h: Html.H<typeof Message.Type>,
  headingLevel: typeof cardProps.Type.headingLevel,
) => {
  const sample = (label: string, props: typeof cardProps.Type) =>
    h.div
      .class("grid min-w-0 gap-2")
      .children(
        h.p.class("m-0 text-caption text-muted").children(label),
        exampleCard(h, { ...props, headingLevel }),
      );

  const examples = "grid min-w-0 items-start gap-3 @3xl:grid-cols-3";

  return h.div.class("@container grid min-w-0 gap-5").children(
    h.div.class("grid min-w-0 items-start gap-3 @xl:grid-cols-2").children(
      sample("Standard", cardExamples.action.props),
      sample("Compact", {
        ...cardExamples.iconOnly.props,
        title: "Tomorrow",
        density: "compact",
      }),
    ),
    h.div.class(examples).children(
      sample("Untitled", {
        items: ["Bins go out on Thursday.", "Leave the recycling by the gate."],
      }),
      sample("Title only", { title: "Notes", items: ["Buy stamps."] }),
      sample("Keyboard focus", {
        ...cardExamples.focus.props,
        title: "Before school",
        items: ["Pack lunch and fill water bottles."],
      }),
    ),
    h.div.class(examples).children(
      sample("Long title", {
        ...cardExamples.long.props,
        items: ["Make up the spare bed."],
        action: "Edit visit list",
        iconOnly: true,
      }),
      sample("Unbroken word", {
        ...cardExamples.unbroken.props,
        action: "Edit rota",
        iconOnly: true,
      }),
      sample("Wide action", {
        ...cardExamples.wideAction.props,
        title: "Shopping list",
        items: ["Milk", "Eggs"],
      }),
    ),
  );
};

export const CardExample = Html.component({
  name: "CardExample",
  props: Schema.Struct({ ...cardProps.fields, gallery: Schema.optional(Schema.Boolean) }),
  model: Schema.Struct({ presses: Schema.Int }),
  message: Message,
}).make({
  init: () => ({ presses: 0 }),
  update: {
    PressedAction: ($) => $.evolve({ presses: $.model.presses + 1 }),
    PressedFocusTitle: ($) =>
      $.evolve({ presses: $.model.presses + 1 }).run(
        HtmlCommand.focus(Title, () => Component.noop),
      ),
  },
  view: (h, { presses }) =>
    h.div
      .class("mx-auto grid min-w-0 max-w-5xl gap-5")
      .children(
        h.props.gallery
          ? gallery(h, h.props.headingLevel)
          : h.div
              .class(h.props.narrow ? "w-full max-w-[320px] min-w-0" : "min-w-0")
              .children(exampleCard(h, h.props)),
        h.output.class("text-label").children(`Presses: ${presses}`),
      ),
});

export const CardCases = Case.make(CardExample, cardExamples);

const CardShowcase = Html.component({
  name: "CardShowcase",
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => CardExample(h, { props: { ...cardExamples.gallery.props, headingLevel: 3 } }),
});

export const showcase: Showcase = { group: "Layout", name: "Card", component: CardShowcase };
