import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { gaps, Stack } from "../../../src/components/ui/stack.ts";
import { frame, tile, unbroken } from "./piece-fixtures.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({ Submitted: {} });

const model = Schema.Struct({ saved: Schema.Int });

const props = Schema.Struct({
  gap: Schema.optional(Schema.Literals(["xsmall", "small", "medium", "large", "xlarge"])),
  as: Schema.optional(Schema.Literals(["div", "list", "form", "section"])),
  items: Schema.Array(Schema.String),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
});

export const StackExample = Html.component({
  name: "StackExample",
  props,
  model,
  message: Message,
}).make({
  init: () => ({ saved: 0 }),
  update: { Submitted: ($) => $.evolve({ saved: $.model.saved + 1 }) },
  view: (h, { saved }) => {
    const { as = "div", gap, items, narrow, rtl } = h.props;
    const tiles = items.map((item) => tile(h, item));

    const stacks = {
      div: () => Stack(h, { gap, children: tiles }),
      list: () =>
        Stack(h, {
          gap,
          element: h.ul.attr("aria-label", "Errands"),
          children: items.map((item) => h.li.key(item).class("fd-piece-tile").children(item)),
        }),
      form: () =>
        Stack(h, {
          gap,
          element: h.form
            .attr("aria-label", "New errand")
            .on("submit", Message.Submitted(), { preventDefault: true }),
          children: [...tiles, Button(h, { label: "Save errands", type: "submit" })],
        }),
      section: () =>
        Stack(h, {
          gap,
          element: h.section.attr("aria-labelledby", "stack-example-title"),
          children: [h.h2.id("stack-example-title").children("Saturday errands"), ...tiles],
        }),
    };

    return h.div
      .class("fd-piece-example", narrow === true && "fd-piece-narrow")
      .attr("dir", rtl === true ? "rtl" : undefined)
      .children(frame(h, stacks[as]()), h.output(`Saved: ${saved}`));
  },
});

const errands = ["Return library books", "Buy bin bags", "Water the herbs"];

/** Stack props for the workbench, the story and tests. */
export const stackExamples = {
  plain: { props: { items: errands } },
  list: { props: { items: errands, as: "list" } },
  form: { props: { items: errands, as: "form" } },
  section: { props: { items: errands, as: "section" } },
  long: { props: { items: [unbroken, "Water the herbs"], narrow: true } },
  rtl: { props: { items: errands, rtl: true } },
} as const;

/** Stack states as cases. */
export const StackCases = Case.make(StackExample, stackExamples);

/** Every state of Stack, for the library overview. */
export const StackShowcase = Html.component({
  name: "StackShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div
      .class("fd-showcase")
      .children(
        gaps.map((gap) =>
          ShowcaseRow(
            h,
            gap === "medium" ? "gap: medium (default)" : `gap: ${gap}`,
            frame(h, Stack(h, { gap, children: errands.slice(0, 2).map((item) => tile(h, item)) })),
          ),
        ),
      ),
});

/** The Stack showcase by itself, for browser tests and pictures. */
export const StackShowcaseCases = Case.make(StackShowcase, { all: {} });

/** Stack's entry in the library overview. */
export const showcase: Showcase = { group: "Layout", name: "Stack", component: StackShowcase };
