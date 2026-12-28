import { Schema } from "effect";
import { Component, UiSchema, type View } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({ PressedAction: {} });

const Title = Html.ref("CardTitle", "h2");

const model = Schema.Struct({ presses: Schema.Int });

const init = () => ({ presses: 0 });

const lines = <M>(h: Html.H<M>, items: ReadonlyArray<string>) =>
  items.map((item) => h.p.key(item).style({ margin: "0" }).children(item));

const narrow = <M>(h: Html.H<M>, ...cards: ReadonlyArray<View.Input<M>>) =>
  h.div
    .class("fd-showcase-narrow")
    .style({ alignItems: "stretch" })
    .children(...cards);

const pair = <M>(h: Html.H<M>, ...cards: ReadonlyArray<View.Input<M>>) =>
  h.div
    .style({
      display: "grid",
      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 270px), 1fr))",
      gap: "calc(var(--fd-ui-spacing) * 3)",
    })
    .children(...cards);

const chores = ["Pack school bag", "Set the table", "Feed the cat"];

const longTitle = "Everything we still need to do before Grandma and Grandpa arrive";

const unbrokenTitle = "Supercalifragilisticexpialidocioushouseholdchorerota";

export const CardExample = Html.component({
  name: "CardExample",
  props: Schema.Struct({
    title: Schema.optional(Schema.String),
    headingLevel: Schema.optional(Schema.Literals([2, 3, 4, 5, 6])),
    action: Schema.optional(Schema.String),
    focusTitle: Schema.optional(Schema.Boolean),
    items: Schema.Array(Schema.String),
    narrow: Schema.optional(Schema.Boolean),
  }),
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedAction: ($) => {
      const next = $.evolve({ presses: $.model.presses + 1 });

      return $.props.focusTitle && $.props.title
        ? next.run(HtmlCommand.focus(Title, () => Component.noop))
        : next;
    },
  },
  view: (h, { presses }) => {
    const { title, headingLevel, action, items } = h.props;
    const children = lines(h, items);

    const card = title
      ? Card(h, {
          title,
          headingLevel,
          titleRef: h.props.focusTitle ? Title : undefined,
          action: action
            ? Button(h, { label: action, variant: "quiet", onPress: Message.PressedAction() })
            : undefined,
          children,
        })
      : Card(h, { children });

    return h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .children(
        h.props.narrow === true ? narrow(h, card) : h.div.children(card),
        h.output(`Presses: ${presses}`),
      );
  },
});

const tonight = { title: "Tonight", items: chores };

/** Card props for the workbench, the story and tests. */
export const cardExamples = {
  titled: { props: tonight },
  untitled: { props: { items: chores } },
  action: { props: { ...tonight, action: "Edit" } },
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

/** Card states as cases. */
export const CardCases = Case.make(CardExample, cardExamples);

/** Every state of Card, for the library overview. */
export const CardShowcase = Html.component({
  name: "CardShowcase",
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedAction: ($) => $.evolve({ presses: $.model.presses + 1 }),
  },
  view: (h, { presses }) => {
    const edit = (accessibleLabel: `${string}Edit${string}`) =>
      Button(h, {
        label: "Edit",
        accessibleLabel,
        variant: "quiet",
        onPress: Message.PressedAction(),
      });

    return h.div.class("fd-showcase").children(
      ShowcaseRow(h, "With and without a title"),
      pair(
        h,
        Card(h, { title: "Tonight", headingLevel: 3, children: lines(h, chores) }),
        Card(h, { children: lines(h, ["Bins go out on Thursday."]) }),
      ),
      ShowcaseRow(h, "With an action, beside a shorter card"),
      pair(
        h,
        Card(h, {
          title: "This week’s dinners",
          headingLevel: 3,
          action: edit("Edit dinners"),
          children: lines(h, [
            "Monday · Tacos",
            "Tuesday · Sheet-pan chicken",
            "Wednesday · Leftovers",
            "Thursday · Vegetable soup and fresh bread",
          ]),
        }),
        Card(h, { title: "Notes", headingLevel: 3, children: lines(h, ["Buy stamps."]) }),
      ),
      ShowcaseRow(h, "Long and unbroken titles in 320px"),
      narrow(
        h,
        Card(h, {
          title: longTitle,
          headingLevel: 3,
          action: edit("Edit visit list"),
          children: lines(h, ["Make up the spare bed."]),
        }),
        Card(h, {
          title: unbrokenTitle,
          headingLevel: 3,
          action: edit("Edit rota"),
          children: lines(h, [unbrokenTitle]),
        }),
      ),
      h.output(`Presses: ${presses}`),
    );
  },
});

/** Card's entry in the library overview. */
export const showcase: Showcase = { group: "Layout", name: "Card", component: CardShowcase };
