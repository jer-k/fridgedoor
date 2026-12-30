import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { gaps, Grid, type Gap } from "../../../src/components/ui/grid.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { frame, tile, unbroken } from "./piece-fixtures.ts";
import type { Showcase } from "./showcase.ts";

export const gridExampleProps = Schema.Struct({
  minColumn: Schema.optional(Schema.Literals(["narrow", "medium", "wide"])),
  gap: Schema.optional(Schema.Literals(gaps)),
  items: Schema.Array(Schema.String),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
});

const sample = <M>(h: Html.H<M>, props: typeof gridExampleProps.Type) => {
  const { gap, items, minColumn = "medium", narrow, rtl } = props;
  const children = items.map((item) => tile(h, item));

  return h.div
    .class("min-w-0", narrow === true && "fd-piece-narrow max-w-full")
    .attr("dir", rtl === true ? "rtl" : undefined)
    .children(frame(h, Grid(h, { gap, minColumn, children })));
};

export const GridExample = Html.component({
  name: "GridExample",
  props: gridExampleProps,
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => h.div.class("fd-piece-example").children(sample(h, h.props)),
});

const week = ["Tacos", "Soup", "Pasta", "Curry", "Pizza", "Salmon", "Stew"];

export const gapSample = (gap: Gap) =>
  ({
    props: { minColumn: "narrow", gap, items: ["Minutes", "Seconds"] },
  }) as const;

const gapPixels: Record<Gap, number> = {
  "2xsmall": 2,
  xsmall: 4,
  small: 8,
  medium: 12,
  large: 16,
  xlarge: 24,
  "2xlarge": 32,
  "3xlarge": 48,
};

const long = [unbroken, "Tomato soup", "Pasta primavera", "Vegetable curry"];

const chores = ["Pack school bags", "Feed the cat", "Take out recycling"];

export const gridExamples = {
  narrow: { props: { minColumn: "narrow", items: week } },
  medium: { props: { minColumn: "medium", items: week } },
  wide: { props: { minColumn: "wide", items: week } },
  longFitted: { props: { minColumn: "wide", items: long, narrow: true } },
  rtl: {
    props: {
      minColumn: "narrow",
      items: ["الاثنين · تاكو", "الثلاثاء · شوربة", "الأربعاء · معكرونة"],
      rtl: true,
    },
  },
  single: { props: { minColumn: "medium", items: ["Tonight · Vegetable curry"] } },
  incomplete: { props: { minColumn: "medium", items: chores } },
} as const;

export const GridCases = Case.make(GridExample, gridExamples);

export const GridShowcase = Html.component({
  name: "GridShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const show = (
      key: string,
      title: string,
      example: { readonly props: typeof gridExampleProps.Type },
    ) =>
      h.div
        .key(key)
        .class("grid min-w-0 grid-cols-1 gap-2")
        .children(Heading(h, { level: 3, children: [title] }), sample(h, example.props));

    const group = (
      title: string,
      split: boolean,
      ...examples: ReadonlyArray<ReturnType<typeof show>>
    ) =>
      h.section
        .class("grid min-w-0 grid-cols-1 gap-3")
        .children(
          Heading(h, { level: 2, size: "subtitle", children: [title] }),
          h.div
            .class("grid min-w-0 grid-cols-1 items-start gap-5", split && "@4xl:grid-cols-2")
            .children(...examples),
        );

    return h.div
      .class("@container mx-auto grid w-full min-w-0 max-w-5xl grid-cols-1 gap-6")
      .children(
        group(
          "Minimum column width",
          false,
          show("narrow", "Narrow · 7rem", gridExamples.narrow),
          show("medium", "Medium · 11rem", gridExamples.medium),
          show("wide", "Wide · 26rem", gridExamples.wide),
        ),
        group(
          "Gap scale",
          true,
          ...gaps.map((gap) => show(`gap-${gap}`, `${gap} · ${gapPixels[gap]}px`, gapSample(gap))),
        ),
        group(
          "Content and direction",
          true,
          show("single", "One item", gridExamples.single),
          show("incomplete", "Incomplete row", gridExamples.incomplete),
          show("long", "Long content", gridExamples.longFitted),
          show("rtl", "Right to left", gridExamples.rtl),
        ),
      );
  },
});

export const GridShowcaseCases = Case.make(GridShowcase, { all: {} });

export const showcase: Showcase = { group: "Layout", name: "Grid", component: GridShowcase };
