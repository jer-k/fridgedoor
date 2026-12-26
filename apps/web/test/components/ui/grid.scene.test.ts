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
  Grid(h, { columns: 2, children: [], class: "wide" });

  // @ts-expect-error: there is no className option.
  Grid(h, { columns: 2, children: [], className: "wide" });

  // @ts-expect-error: there is no style option.
  Grid(h, { columns: 2, children: [], style: { inlineSize: "100%" } });

  // @ts-expect-error: a finished element takes no classes.
  Grid(h, { columns: 2, children: [] }).class("wide");

  // @ts-expect-error: a finished element takes no styles.
  Grid(h, { columns: 2, children: [] }).style({ inlineSize: "100%" });

  // @ts-expect-error: a grid takes columns or minColumn.
  Grid(h, { children: [] });

  // @ts-expect-error: a grid never takes both.
  Grid(h, { columns: 2, minColumn: "narrow", children: [] });

  // @ts-expect-error: there are two to four columns.
  Grid(h, { columns: 5, children: [] });

  // @ts-expect-error: column widths are names, never lengths.
  Grid(h, { minColumn: "9rem", children: [] });
};

describe("Grid", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("draws each child once", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(GridExample, gridExamples.two.props);

      scene.expect(Locator.text("Fri · Pizza")).toExist();
    }),
  );
});
