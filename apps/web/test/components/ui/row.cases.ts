import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Avatar } from "../../../src/components/ui/avatar.ts";
import { Button } from "../../../src/components/ui/button.ts";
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

/** Row's entry in the library overview. */
export const showcase: Showcase = { group: "Layout", name: "Row", component: RowShowcase };
