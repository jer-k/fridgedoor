import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { dress, gapClasses, type Gap } from "./internal/piece.ts";
import "./grid.css";

export { gaps, type Gap } from "./internal/piece.ts";

/** The least a column may be: 7, 11 or 26rem, larger on walls. */
export type GridMinColumn = "narrow" | "medium" | "wide";

/** Every least column width, for showcases and controls. */
export const gridMinColumns: ReadonlyArray<GridMinColumn> = ["narrow", "medium", "wide"];

const fitted: Record<GridMinColumn, string> = {
  narrow: "fd-grid-narrow",
  medium: "fd-grid-medium",
  wide: "fd-grid-wide",
};

/** What a grid holds. There is no way to add classes or styles. */
export interface GridOptions<M, R, E, N, Tag extends string, C extends ReadonlyArray<unknown>> {
  /** One cell each, in reading order. */
  readonly children: C;
  /**
   * Fits as many columns of at least this width as there is room for, and one
   * when there is room for less.
   */
  readonly minColumn: GridMinColumn;
  /** The space between cells. Defaults to `medium`. */
  readonly gap?: Gap | undefined;
  /**
   * The element to draw on, when a `div` isn't enough: `h.ul`, a `form` with
   * its submit handler, a named `section`. Give it no class or style.
   */
  readonly element?: Html.Element<M, R, E, N, Tag> | undefined;
}

/** Equal columns, filled row by row. Use it for things that compare, such as stats or cards. */
export const Grid = <
  M,
  S,
  const C extends ReadonlyArray<View.Input<M, S>>,
  R = never,
  E = never,
  N = never,
  Tag extends string = string,
>(
  h: Html.H<M>,
  options: GridOptions<M, R, E, N, Tag, C>,
): View.Element<M, NoInfer<R | View.Requirements<C[number]>>> => {
  const classes = `grid list-none *:min-w-0 ${fitted[options.minColumn]} ${gapClasses[options.gap ?? "medium"]}`;

  return View.build(
    options.element === undefined ? dress(h.div, classes) : dress(options.element, classes),
    options.children,
  );
};
