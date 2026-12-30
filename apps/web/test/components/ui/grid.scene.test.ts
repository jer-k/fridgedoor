/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Grid } from "../../../src/components/ui/grid.ts";
import { GridExample, gridExamples } from "./grid.cases.ts";

const closedApi = <M>(h: Html.H<M>) => {
  // @ts-expect-error: there is no class option.
  Grid(h, { minColumn: "narrow", children: [], class: "wide" });

  // @ts-expect-error: there is no className option.
  Grid(h, { minColumn: "narrow", children: [], className: "wide" });

  // @ts-expect-error: there is no style option.
  Grid(h, { minColumn: "narrow", children: [], style: { inlineSize: "100%" } });

  // @ts-expect-error: a finished element takes no classes.
  Grid(h, { minColumn: "narrow", children: [] }).class("wide");

  // @ts-expect-error: a finished element takes no styles.
  Grid(h, { minColumn: "narrow", children: [] }).style({ inlineSize: "100%" });

  // @ts-expect-error: a grid needs a column width.
  Grid(h, { children: [] });

  // @ts-expect-error: there is no fixed column count.
  Grid(h, { minColumn: "narrow", columns: 2, children: [] });

  // @ts-expect-error: column widths are names, never lengths.
  Grid(h, { minColumn: "9rem", children: [] });
};

describe("Grid", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("draws each child once", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(GridExample, gridExamples.medium.props);

      for (const meal of gridExamples.medium.props.items) {
        scene.expect(Locator.text(meal)).toExist();
      }
    }),
  );
});
