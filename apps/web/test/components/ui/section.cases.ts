import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { plus } from "../../../src/components/ui/icons/plus.ts";
import { Section } from "../../../src/components/ui/section.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import "./section.cases.css";

const Message = UiSchema.TaggedEnum({ PressedAction: {} });

const model = Schema.Struct({ presses: Schema.Int });

const props = Schema.Struct({
  title: Schema.String,
  detail: Schema.optional(Schema.String),
  headingLevel: Schema.optional(Schema.Literals([2, 3, 4, 5, 6])),
  actionLabel: Schema.optional(Schema.String),
  items: Schema.Array(Schema.String),
  narrow: Schema.optional(Schema.Boolean),
});

const card = <M>(h: Html.H<M>, text: string) => Card(h, { children: [text] });

export const SectionExample = Html.component({
  name: "SectionExample",
  props,
  model,
  message: Message,
}).make({
  init: () => ({ presses: 0 }),
  update: { PressedAction: ($) => $.evolve({ presses: $.model.presses + 1 }) },
  view: (h, { presses }) => {
    const { actionLabel, detail, headingLevel, items, narrow, title } = h.props;

    return h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .children(
        h.div.class(narrow === true && "fd-section-narrow").children(
          Section(h, {
            title,
            detail,
            headingLevel,
            action:
              actionLabel === undefined
                ? undefined
                : Button(h, { label: actionLabel, icon: plus, onPress: Message.PressedAction() }),
            children: items.map((item) => card(h, item)),
          }),
        ),
        h.output(`Presses: ${presses}`),
      );
  },
});

const items = ["Sheet-pan chicken and greens", "Tacos"];

/** Section props for the workbench, the story and tests. */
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

/** Section states as cases. */
export const SectionCases = Case.make(SectionExample, sectionExamples);

/** Every state of Section, for the library overview. */
export const SectionShowcase = Html.component({
  name: "SectionShowcase",
  model,
  message: Message,
}).make({
  init: () => ({ presses: 0 }),
  update: { PressedAction: ($) => $.evolve({ presses: $.model.presses + 1 }) },
  view: (h, { presses }) => {
    const add = (label: string) =>
      Button(h, { label, icon: plus, onPress: Message.PressedAction() });

    const cards = (...texts: ReadonlyArray<string>) => texts.map((text) => card(h, text));

    return h.div.class("fd-showcase").children(
      ShowcaseRow(
        h,
        "Title, detail and action",
        h.div.class("fd-section-stack").children(
          Section(h, { title: "Leftovers", headingLevel: 3, children: cards("Tacos") }),
          Section(h, {
            title: "Next week",
            headingLevel: 3,
            detail: "5 dinners planned",
            children: cards("Sheet-pan chicken and greens", "Lentil soup"),
          }),
          Section(h, {
            title: "Lists",
            headingLevel: 3,
            action: add("Add list"),
            children: cards("Groceries", "Hardware store"),
          }),
          Section(h, {
            title: "Recipes",
            headingLevel: 3,
            detail: "24 saved",
            action: add("Add recipe"),
            children: cards("Pancakes", "Minestrone"),
          }),
        ),
      ),
      ShowcaseRow(
        h,
        "Long and unbroken text in 320px",
        h.div.class("fd-section-stack fd-section-narrow").children(
          Section(h, {
            title: "Chores for the long holiday weekend at Grandma's",
            headingLevel: 3,
            action: add("Add chore"),
            children: cards("Water the herbs"),
          }),
          Section(h, {
            title: "Supercalifragilisticexpialidocioushousehold",
            headingLevel: 3,
            detail: "Supercalifragilisticexpialidocioushouseholddetailsandmore",
            action: add("Add"),
            children: cards("Supercalifragilisticexpialidocioushouseholddetailsandmore"),
          }),
        ),
      ),
      h.output(`Presses: ${presses}`),
    );
  },
});

/** Section's entry in the library overview. */
export const showcase: Showcase = { group: "Layout", name: "Section", component: SectionShowcase };
