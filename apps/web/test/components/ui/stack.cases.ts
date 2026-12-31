import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { gaps, Stack, type Gap } from "../../../src/components/ui/stack.ts";
import { frame, gapPixels, tile, tileClass, unbroken } from "./piece-fixtures.ts";
import type { Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({ Submitted: {} });

const model = Schema.Struct({ saved: Schema.Int });

export const stackExampleProps = Schema.Struct({
  gap: Schema.optional(Schema.Literals(gaps)),
  as: Schema.optional(Schema.Literals(["div", "list", "form", "section"])),
  items: Schema.Array(Schema.String),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
  embedded: Schema.optional(Schema.Boolean),
});

const errands = ["Return library books", "Buy bin bags", "Water the herbs"];

export const StackExample = Html.component({
  name: "StackExample",
  props: stackExampleProps,
  model,
  message: Message,
}).make({
  init: () => ({ saved: 0 }),
  update: { Submitted: ($) => $.evolve({ saved: $.model.saved + 1 }) },
  view: (h, { saved }) => {
    const { as = "div", embedded, gap, items, narrow, rtl } = h.props;
    const tiles = items.map((item) => tile(h, item));

    const stacks = {
      div: () => Stack(h, { gap, children: tiles }),
      list: () =>
        Stack(h, {
          gap,
          element: h.ul.attr("aria-label", "Errands"),
          children: items.map((item) => h.li.key(item).class(tileClass).children(item)),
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
          children: [
            Heading(h, {
              level: embedded === true ? 4 : 2,
              id: "stack-example-title",
              children: ["Saturday errands"],
            }),
            ...tiles,
          ],
        }),
    };

    return h.div
      .class(
        "grid min-w-0 grid-cols-1 gap-3 font-sans text-body font-normal text-ink",
        embedded !== true && "p-4",
        narrow === true && "box-border w-full max-w-[320px]",
      )
      .attr("dir", rtl === true ? "rtl" : undefined)
      .children(
        frame(h, stacks[as]()),
        as === "form" && h.output.class("text-caption text-muted").children(`Saved: ${saved}`),
      );
  },
});

export const stackExamples = {
  plain: { props: { items: errands } },
  list: { props: { items: errands, as: "list" } },
  form: { props: { items: errands, as: "form" } },
  section: { props: { items: errands, as: "section" } },
  long: { props: { items: [unbroken, "Water the herbs"], narrow: true } },
  rtl: { props: { items: errands, rtl: true } },
} as const;

export const StackCases = Case.make(StackExample, stackExamples);

export const stackGapExample = (gap: Gap) => ({ props: { items: errands, gap } });

export const StackShowcase = Html.component({
  name: "StackShowcase",
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const gapExample = (gap: Gap) =>
      h.div
        .key(gap)
        .class("grid min-w-0 grid-cols-1 gap-2")
        .children(
          h.p
            .class("m-0 text-caption text-muted")
            .children(`${gap} · ${gapPixels[gap]}px${gap === "medium" ? " · default" : ""}`),
          frame(h, Stack(h, { gap, children: errands.slice(0, 2).map((item) => tile(h, item)) })),
        );

    const example = (label: string, name: keyof typeof stackExamples) =>
      h.div
        .key(name)
        .class("grid min-w-0 grid-cols-1 gap-2")
        .children(
          h.p.class("m-0 text-caption text-muted").children(label),
          StackExample(h, {
            key: name,
            props: { ...stackExamples[name].props, embedded: true },
          }),
        );

    return h.div
      .class("@container mx-auto grid w-full max-w-5xl min-w-0 grid-cols-1 gap-6")
      .children(
        h.section
          .class("grid min-w-0 grid-cols-1 gap-3")
          .children(
            Heading(h, { level: 3, children: ["Gap scale"] }),
            h.div
              .class("grid min-w-0 grid-cols-1 items-start gap-4 @2xl:grid-cols-2")
              .children(...gaps.map(gapExample)),
          ),
        h.section
          .class("grid min-w-0 grid-cols-1 gap-3")
          .children(
            Heading(h, { level: 3, children: ["Elements"] }),
            h.div
              .class("grid min-w-0 grid-cols-1 items-start gap-4 @2xl:grid-cols-2")
              .children(
                example("Plain div", "plain"),
                example("List", "list"),
                example("Form", "form"),
                example("Named section", "section"),
                example("Long text at 320px", "long"),
                example("Right to left", "rtl"),
              ),
          ),
      );
  },
});

export const StackShowcaseCases = Case.make(StackShowcase, { all: {} });

export const showcase: Showcase = { group: "Layout", name: "Stack", component: StackShowcase };
