import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Heading, headingSizes } from "../../../src/components/ui/heading.ts";
import { frame, unbroken } from "./piece-fixtures.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const props = Schema.Struct({
  text: Schema.String,
  level: Schema.Literals([2, 3, 4, 5, 6]),
  size: Schema.optional(Schema.Literals(["heading", "subtitle"])),
  id: Schema.optional(Schema.String),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
});

export const HeadingExample = Html.component({
  name: "HeadingExample",
  props,
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const { id, level, narrow, rtl, size, text } = h.props;

    return h.div
      .class("fd-piece-example", narrow === true && "fd-piece-narrow")
      .attr("dir", rtl === true ? "rtl" : undefined)
      .children(frame(h, Heading(h, { level, size, id, children: [text] })));
  },
});

/** Heading props for the workbench, the story and tests. */
export const headingExamples = {
  plain: { props: { text: "This week's dinners", level: 2 } },
  subtitle: { props: { text: "This week's dinners", level: 2, size: "subtitle" } },
  focusable: { props: { text: "Groceries", level: 3, id: "heading-example" } },
  deepest: { props: { text: "Frozen", level: 6 } },
  long: { props: { text: unbroken, level: 2, size: "subtitle", narrow: true } },
  rtl: { props: { text: "This week's dinners", level: 2, rtl: true } },
} as const;

/** Heading states as cases. */
export const HeadingCases = Case.make(HeadingExample, headingExamples);

/** Every state of Heading, for the library overview. */
export const HeadingShowcase = Html.component({
  name: "HeadingShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div.class("fd-showcase").children(
      headingSizes.map((size) =>
        ShowcaseRow(
          h,
          size === "heading" ? "size: heading (default)" : "size: subtitle",
          frame(h, Heading(h, { level: 3, size, children: ["This week's dinners"] })),
        ),
      ),
      ShowcaseRow(
        h,
        "A long name wraps",
        frame(
          h,
          Heading(h, {
            level: 3,
            size: "subtitle",
            children: ["Chores for the long holiday weekend at Grandma's"],
          }),
        ),
      ),
    ),
});

/** The Heading showcase by itself, for browser tests and pictures. */
export const HeadingShowcaseCases = Case.make(HeadingShowcase, { all: {} });

/** Heading's entry in the library overview. */
export const showcase: Showcase = { group: "Display", name: "Heading", component: HeadingShowcase };
