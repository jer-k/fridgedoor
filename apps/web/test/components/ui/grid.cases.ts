import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Grid, gridColumns, gridMinColumns } from "../../../src/components/ui/grid.ts";
import { frame, tile, unbroken } from "./piece-fixtures.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const props = Schema.Struct({
  columns: Schema.optional(Schema.Literals([2, 3, 4])),
  minColumn: Schema.optional(Schema.Literals(["narrow", "medium", "wide"])),
  gap: Schema.optional(Schema.Literals(["xsmall", "small", "medium", "large", "xlarge"])),
  items: Schema.Array(Schema.String),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
});

export const GridExample = Html.component({
  name: "GridExample",
  props,
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const { columns, gap, items, minColumn = "medium", narrow, rtl } = h.props;
    const children = items.map((item) => tile(h, item));

    return h.div
      .class("fd-piece-example", narrow === true && "fd-piece-narrow")
      .attr("dir", rtl === true ? "rtl" : undefined)
      .children(
        frame(
          h,
          columns === undefined
            ? Grid(h, { gap, minColumn, children })
            : Grid(h, { gap, columns, children }),
        ),
      );
  },
});

const days = ["Mon · Tacos", "Tue · Soup", "Wed · Pasta", "Thu · Curry", "Fri · Pizza"];

const long = [unbroken, "Tacos", "Soup", "Pasta"];

/** Grid props for the workbench, the story and tests. */
export const gridExamples = {
  two: { props: { columns: 2, items: days } },
  three: { props: { columns: 3, items: days } },
  four: { props: { columns: 4, items: days } },
  narrow: { props: { minColumn: "narrow", items: days } },
  medium: { props: { minColumn: "medium", items: days } },
  wide: { props: { minColumn: "wide", items: days } },
  longFixed: { props: { columns: 4, items: long, narrow: true } },
  longFitted: { props: { minColumn: "wide", items: long, narrow: true } },
  rtl: { props: { minColumn: "narrow", items: days, rtl: true } },
} as const;

/** Grid states as cases. */
export const GridCases = Case.make(GridExample, gridExamples);

/** Every state of Grid, for the library overview. */
export const GridShowcase = Html.component({
  name: "GridShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div.class("fd-showcase").children(
      gridColumns.map((columns) =>
        ShowcaseRow(
          h,
          `columns: ${columns}`,
          frame(h, Grid(h, { columns, children: days.slice(0, 4).map((day) => tile(h, day)) })),
        ),
      ),
      gridMinColumns.map((minColumn) =>
        ShowcaseRow(
          h,
          `minColumn: ${minColumn} (${{ narrow: "7", medium: "11", wide: "26" }[minColumn]}rem)`,
          frame(h, Grid(h, { minColumn, children: days.map((day) => tile(h, day)) })),
        ),
      ),
    ),
});

/** The Grid showcase by itself, for browser tests and pictures. */
export const GridShowcaseCases = Case.make(GridShowcase, { all: {} });

/** Grid's entry in the library overview. */
export const showcase: Showcase = { group: "Layout", name: "Grid", component: GridShowcase };
