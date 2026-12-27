import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Avatar } from "../../../src/components/ui/avatar.ts";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { Checkbox } from "../../../src/components/ui/checkbox.ts";
import { Dialog } from "../../../src/components/ui/dialog.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { Grid } from "../../../src/components/ui/grid.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { Input } from "../../../src/components/ui/input.ts";
import { Stack } from "../../../src/components/ui/stack.ts";
import { Text } from "../../../src/components/ui/text.ts";
import { Row } from "../../../src/components/ui/row.ts";
import { frame, tile, unbroken } from "./piece-fixtures.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({ Pressed: {} });

const model = Schema.Struct({ presses: Schema.Int });

const props = Schema.Struct({
  text: Schema.String,
  control: Schema.String,
  gap: Schema.optional(Schema.Literals(["xsmall", "small", "medium", "large", "xlarge"])),
  align: Schema.optional(Schema.Literals(["center", "start", "baseline"])),
  justify: Schema.optional(Schema.Literals(["start", "between", "end"])),
  grow: Schema.optional(Schema.Literals(["first", "last"])),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
});

export const RowExample = Html.component({
  name: "RowExample",
  props,
  model,
  message: Message,
}).make({
  init: () => ({ presses: 0 }),
  update: { Pressed: ($) => $.evolve({ presses: $.model.presses + 1 }) },
  view: (h, { presses }) => {
    const { align, control, gap, grow, justify, narrow, rtl, text } = h.props;
    const words = tile(h, text);
    const button = Button(h, { label: control, onPress: Message.Pressed() });

    return h.div
      .class("fd-piece-example", narrow === true && "fd-piece-narrow")
      .attr("dir", rtl === true ? "rtl" : undefined)
      .children(
        frame(
          h,
          Row(h, {
            gap,
            align,
            justify,
            grow,
            children: grow === "last" ? [button, words] : [words, button],
          }),
        ),
        h.output(`Presses: ${presses}`),
      );
  },
});

const name = "Sheet-pan chicken and greens";

/** Row props for the workbench, the story and tests. */
export const rowExamples = {
  plain: { props: { text: "Bin night", control: "Done" } },
  first: { props: { text: name, control: "Edit", grow: "first" } },
  last: { props: { text: name, control: "Edit", grow: "last" } },
  narrow: { props: { text: name, control: "Remove from week", grow: "first", narrow: true } },
  longFirst: { props: { text: unbroken, control: "Remove", grow: "first", narrow: true } },
  longLast: { props: { text: unbroken, control: "Remove", grow: "last", narrow: true } },
  longControl: {
    props: { text: "Tacos", control: unbroken, grow: "first", narrow: true },
  },
  longPlain: { props: { text: unbroken, control: "Done", narrow: true } },
  rtl: { props: { text: name, control: "Edit", grow: "first", narrow: true, rtl: true } },
} as const;

/** Row states as cases. */
export const RowCases = Case.make(RowExample, rowExamples);

/** Every state of Row, for the library overview. */
export const RowShowcase = Html.component({
  name: "RowShowcase",
  model,
  message: Message,
}).make({
  init: () => ({ presses: 0 }),
  update: { Pressed: ($) => $.evolve({ presses: $.model.presses + 1 }) },
  view: (h) => {
    const press = (label: string) => Button(h, { label, onPress: Message.Pressed() });
    const meals = () => [tile(h, "Tacos"), tile(h, "Lentil soup"), press("Add")];
    const tall = () => tile(h, "Bin night", h.div("Green bin", h.br, "Before 7 AM"));

    return h.div.class("fd-showcase").children(
      ShowcaseRow(h, "justify: start (default)", frame(h, Row(h, { children: meals() }))),
      ShowcaseRow(
        h,
        "justify: between",
        frame(h, Row(h, { justify: "between", children: meals() })),
      ),
      ShowcaseRow(h, "justify: end", frame(h, Row(h, { justify: "end", children: meals() }))),
      ShowcaseRow(
        h,
        "align: center (default)",
        frame(h, Row(h, { children: [tall(), press("Done")] })),
      ),
      ShowcaseRow(
        h,
        "align: start",
        frame(h, Row(h, { align: "start", children: [tall(), press("Done")] })),
      ),
      ShowcaseRow(
        h,
        "align: baseline",
        frame(h, Row(h, { align: "baseline", children: [tall(), press("Done")] })),
      ),
      ShowcaseRow(
        h,
        'grow: "first", text then a control',
        frame(
          h,
          Row(h, {
            grow: "first",
            children: [tile(h, "Sheet-pan chicken and greens"), press("Edit meal")],
          }),
        ),
      ),
      ShowcaseRow(
        h,
        'grow: "last", a picture then text',
        frame(
          h,
          Row(h, {
            grow: "last",
            children: [
              Avatar(h, { name: "Jules Park", color: "#3b7dd8" }),
              tile(h, "Jules takes the recycling out"),
            ],
          }),
        ),
      ),
      ShowcaseRow(
        h,
        "Wraps when it doesn't fit",
        frame(
          h,
          Row(h, {
            children: ["Milk", "Eggs", "Coffee beans", "Dishwasher tablets", "Bananas"].map(
              (item) => tile(h, item),
            ),
          }),
        ),
      ),
    );
  },
});

/** The Row showcase by itself, for browser tests and pictures. */
export const RowShowcaseCases = Case.make(RowShowcase, { all: {} });

/** Where `WordsExample` puts its words. */
export const wordPlaces = [
  "alone",
  "firstText",
  "lastText",
  "firstStack",
  "lastStack",
  "firstField",
  "gridCell",
  "cardText",
  "cardHeading",
  "dialogText",
  "dialogHeading",
  "pageRow",
  "pageColumn",
  "wrappedRow",
  "wrappedGrid",
  "boardAvatar",
  "boardCheckbox",
] as const;

const wordsProps = Schema.Struct({
  place: Schema.Literals(wordPlaces),
  long: Schema.optional(Schema.Boolean),
});

const WordsMessage = UiSchema.TaggedEnum({
  Pressed: {},
  Toggled: {},
  Typed: { value: Schema.String },
});

/** Words in each place a long or ordinary one can push a layout apart. */
export const WordsExample = Html.component({
  name: "WordsExample",
  props: wordsProps,
  model: Schema.Struct({ value: Schema.String }),
  message: WordsMessage,
}).make({
  init: () => ({ value: "" }),
  update: {
    Pressed: ($) => $.model,
    Toggled: ($) => $.model,
    Typed: ($, { value }) => $.evolve({ value }),
  },
  view: (h, { value }) => {
    const { long, place } = h.props;
    const words = long === true ? unbroken : "Put the Christmas decorations away";
    const text = () => Text(h, { children: [words] });
    const heading = () => Heading(h, { level: 3, children: [words] });

    const stack = () =>
      Stack(h, {
        gap: "xsmall",
        children: [
          text(),
          Text(h, { size: "caption", tone: "muted", children: ["Every Tuesday"] }),
        ],
      });

    const lead = () => Avatar(h, { name: "Jules Park", color: "#3b7dd8" });
    const edit = () => Button(h, { label: "Edit", onPress: WordsMessage.Pressed() });

    const tick = () =>
      Checkbox(h, { label: "Done", checked: false, onToggle: () => WordsMessage.Toggled() });

    const boardCard = (first: ReturnType<typeof tick>) =>
      h.div
        .class("fd-piece-board-card")
        .children(Card(h, { children: [Row(h, { grow: "last", children: [first, text()] })] }));

    const places = {
      alone: text,
      firstText: () => Row(h, { grow: "first", children: [text(), edit()] }),
      lastText: () => Row(h, { grow: "last", children: [lead(), text()] }),
      firstStack: () => Row(h, { grow: "first", children: [stack(), edit()] }),
      lastStack: () => Row(h, { grow: "last", children: [lead(), stack()] }),
      firstField: () =>
        Row(h, {
          grow: "first",
          align: "start",
          children: [
            Field(h, {
              key: "item",
              label: long === true ? words : "Add an item",
              control: (field) =>
                Input(h, {
                  field,
                  value,
                  onInput: (value) => WordsMessage.Typed({ value }),
                }),
            }),
            edit(),
          ],
        }),
      gridCell: () => Grid(h, { minColumn: "narrow", children: [text(), text()] }),
      cardText: () => Card(h, { children: [text()] }),
      cardHeading: () => Card(h, { children: [heading()] }),
      dialogText: () =>
        Dialog(h, {
          open: true,
          title: "Chore",
          onClose: WordsMessage.Pressed(),
          actions: (close) => [Button(h, { label: "Close", part: close })],
          children: [text()],
        }),
      dialogHeading: () =>
        Dialog(h, {
          open: true,
          title: "Chore",
          onClose: WordsMessage.Pressed(),
          actions: (close) => [Button(h, { label: "Close", part: close })],
          children: [heading()],
        }),
      pageRow: () => h.div.class("fd-piece-page-row").children(text()),
      pageColumn: () => h.div.class("fd-piece-page-column").children(text(), heading()),
      wrappedRow: () => h.div.class("fd-piece-page-row").children(h.div(text())),
      wrappedGrid: () => h.div.class("fd-piece-page-grid").children(h.div(text())),
      boardAvatar: () => boardCard(lead()),
      boardCheckbox: () => boardCard(tick()),
    };

    return h.div.class("fd-piece-example").children(frame(h, places[place]()));
  },
});

/** Every place with a long word, for browser tests. */
export const WordsCases = Case.make(
  WordsExample,
  Object.fromEntries(
    wordPlaces.flatMap((place) => [
      [place, { props: { place } }],
      [`${place}Long`, { props: { place, long: true } }],
    ]),
  ),
);

/** Row's entry in the library overview. */
export const showcase: Showcase = { group: "Layout", name: "Row", component: RowShowcase };
