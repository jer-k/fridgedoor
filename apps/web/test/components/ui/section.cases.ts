import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { plus } from "../../../src/components/ui/icons/plus.ts";
import { Section } from "../../../src/components/ui/section.ts";
import type { Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({ PressedAction: {} });

const model = Schema.Struct({ presses: Schema.Int });

export const sectionExampleProps = Schema.Struct({
  title: Schema.String,
  detail: Schema.optional(Schema.String),
  headingLevel: Schema.optional(Schema.Literals([2, 3, 4, 5, 6])),
  actionLabel: Schema.optional(Schema.String),
  items: Schema.Array(Schema.String),
  narrow: Schema.optional(Schema.Boolean),
});

const sample = (
  h: Html.H<typeof Message.Type>,
  { actionLabel, detail, headingLevel, items, narrow, title }: typeof sectionExampleProps.Type,
) =>
  h.div.class("min-w-0", narrow === true && "w-full max-w-[320px]").children(
    Section(h, {
      title,
      detail,
      headingLevel,
      action:
        actionLabel === undefined
          ? undefined
          : Button(h, { label: actionLabel, icon: plus, onPress: Message.PressedAction() }),
      children: items.map((item) => Card(h, { children: [item] })),
    }),
  );

const status = (h: Html.H<typeof Message.Type>, presses: number) =>
  h.output.class("text-caption text-muted").children(`Presses: ${presses}`);

export const SectionExample = Html.component({
  name: "SectionExample",
  props: sectionExampleProps,
  model,
  message: Message,
}).make({
  init: () => ({ presses: 0 }),
  update: { PressedAction: ($) => $.evolve({ presses: $.model.presses + 1 }) },
  view: (h, { presses }) =>
    h.div.class("grid min-w-0 grid-cols-1 gap-3").children(sample(h, h.props), status(h, presses)),
});

const items = ["Sheet-pan chicken and greens", "Tacos"];

export const sectionExamples = {
  title: { props: { title: "Recipes", items } },
  detail: { props: { title: "Recipes", detail: "24 saved", items } },
  action: { props: { title: "Recipes", actionLabel: "Add recipe", items } },
  both: { props: { title: "Recipes", detail: "24 saved", actionLabel: "Add recipe", items } },
  narrow: { props: { title: "Recipes", actionLabel: "Add recipe", items, narrow: true } },
  long: {
    props: {
      title: "Chores for the long holiday weekend at Grandma's",
      actionLabel: "Add chore",
      items: ["Water the herbs"],
      narrow: true,
    },
  },
  unbroken: {
    props: {
      title: "Supercalifragilisticexpialidocioushousehold",
      detail: "Supercalifragilisticexpialidocioushouseholddetailsandmore",
      actionLabel: "Add",
      items: ["Supercalifragilisticexpialidocioushouseholddetailsandmore"],
      narrow: true,
    },
  },
} as const;

export const SectionCases = Case.make(SectionExample, sectionExamples);

export const SectionShowcase = Html.component({
  name: "SectionShowcase",
  model,
  message: Message,
}).make({
  init: () => ({ presses: 0 }),
  update: { PressedAction: ($) => $.evolve({ presses: $.model.presses + 1 }) },
  view: (h, { presses }) => {
    const example = (label: string, props: typeof sectionExampleProps.Type) =>
      h.div
        .class("grid min-w-0 grid-cols-1 gap-2")
        .children(
          h.p.class("m-0 text-caption text-muted wrap-anywhere").children(label),
          sample(h, { ...props, headingLevel: 3 }),
        );

    return h.div
      .class("@container mx-auto grid w-full max-w-5xl min-w-0 grid-cols-1 gap-6")
      .children(
        h.div.class("grid min-w-0 grid-cols-1 items-start gap-6 @2xl:grid-cols-2").children(
          example("Heading only", { title: "Leftovers", items: ["Tacos"] }),
          example("With action", { title: "Lists", actionLabel: "Add list", items: ["Groceries"] }),
          example("With detail", {
            title: "Next week",
            detail: "5 dinners planned",
            items: ["Sheet-pan chicken and greens", "Lentil soup"],
          }),
          example("With detail and action", {
            ...sectionExamples.both.props,
            items: ["Pancakes", "Minestrone"],
          }),
          example("Long title", sectionExamples.long.props),
          example("Unbroken text", sectionExamples.unbroken.props),
        ),
        status(h, presses),
      );
  },
});

export const showcase: Showcase = { group: "Layout", name: "Section", component: SectionShowcase };
