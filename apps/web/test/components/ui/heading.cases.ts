import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { Text } from "../../../src/components/ui/text.ts";
import { frame, unbroken } from "./piece-fixtures.ts";
import type { Showcase } from "./showcase.ts";

export const headingExampleProps = Schema.Struct({
  text: Schema.String,
  level: Schema.Literals([2, 3, 4, 5, 6]),
  size: Schema.optional(Schema.Literals(["heading", "subtitle"])),
  id: Schema.optional(Schema.String),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
});

const sample = <M>(h: Html.H<M>, { id, level, size, text }: typeof headingExampleProps.Type) =>
  Heading(h, { level, size, id, children: [text] });

export const HeadingExample = Html.component({
  name: "HeadingExample",
  props: headingExampleProps,
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const { narrow, rtl } = h.props;

    return h.div
      .class("fd-piece-example", narrow === true && "fd-piece-narrow max-w-full")
      .attr("dir", rtl === true ? "rtl" : undefined)
      .children(frame(h, sample(h, h.props)));
  },
});

export const headingExamples = {
  plain: { props: { text: "This week’s dinners", level: 2 } },
  subtitle: { props: { text: "This week’s dinners", level: 2, size: "subtitle" } },
  focusable: { props: { text: "Groceries", level: 3, id: "heading-example" } },
  level2: { props: { text: "Meals", level: 2 } },
  level3: { props: { text: "Wednesday", level: 3 } },
  level4: { props: { text: "Dinner", level: 4 } },
  level5: { props: { text: "Ingredients", level: 5 } },
  deepest: { props: { text: "Frozen", level: 6 } },
  long: { props: { text: unbroken, level: 2, size: "subtitle", narrow: true } },
  wrapping: {
    props: {
      text: "Meals and shopping plans for Grandma and Grandpa’s holiday visit",
      level: 2,
      size: "subtitle",
      narrow: true,
    },
  },
  rtl: { props: { text: "وجبات هذا الأسبوع", level: 2, rtl: true } },
} as const;

export const HeadingCases = Case.make(HeadingExample, headingExamples);

export const HeadingShowcase = Html.component({
  name: "HeadingShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const {
      plain,
      subtitle,
      level2,
      level3,
      level4,
      level5,
      deepest,
      wrapping,
      long,
      rtl,
      focusable,
    } = headingExamples;

    const label = (text: string) => Text(h, { size: "label", tone: "muted", children: [text] });

    const example = (
      name: string,
      { props }: { readonly props: typeof headingExampleProps.Type },
    ) =>
      h.div
        .class("grid min-w-0 grid-cols-1 gap-2")
        .children(
          label(name),
          h.div.attr("dir", props.rtl ? "rtl" : undefined).children(frame(h, sample(h, props))),
        );

    const levels = [level2, level3, level4, level5, deepest].map(({ props }) =>
      h.div
        .class("grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-3")
        .children(label(`h${props.level}`), sample(h, props)),
    );

    return h.div.class("@container mx-auto w-full min-w-0 max-w-5xl").children(
      h.div.class("grid min-w-0 grid-cols-1 items-start gap-6 @2xl:grid-cols-2").children(
        example("Heading (default)", plain),
        example("Subtitle", subtitle),
        h.div
          .class("grid min-w-0 grid-cols-1 gap-2")
          .children(
            label("Heading levels"),
            frame(h, h.div.class("grid min-w-0 grid-cols-1 gap-4").children(...levels)),
          ),
        h.div
          .class("grid min-w-0 grid-cols-1 gap-4")
          .children(example("Long heading", wrapping), example("Unbroken word", long)),
        h.div.class("grid min-w-0 grid-cols-1 gap-2").children(
          label("Keyboard focus"),
          frame(
            h,
            h.div.class("grid min-w-0 grid-cols-1 gap-2").children(
              h.div.children(
                Button(h, {
                  label: "Jump to Groceries",
                  href: `#${focusable.props.id}`,
                  variant: "quiet",
                }),
              ),
              sample(h, focusable.props),
            ),
          ),
        ),
        example("Right to left", rtl),
      ),
    );
  },
});

export const HeadingShowcaseCases = Case.make(HeadingShowcase, { all: {} });

export const showcase: Showcase = { group: "Display", name: "Heading", component: HeadingShowcase };
