import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { dress, gapClasses, type Gap } from "./internal/piece.ts";
import "./grid.css";

export { gaps, type Gap } from "./internal/piece.ts";

/** A fixed number of equal columns, at every width. */
export type GridColumns = 2 | 3 | 4;

/** The least a column may be: 7, 11 or 26rem, larger on walls. */
export type GridMinColumn = "narrow" | "medium" | "wide";

/** Every column count, for showcases and controls. */
export const gridColumns: ReadonlyArray<GridColumns> = [2, 3, 4];

/** Every least column width, for showcases and controls. */
export const gridMinColumns: ReadonlyArray<GridMinColumn> = ["narrow", "medium", "wide"];

const counts: Record<GridColumns, string> = {
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
};

const fitted: Record<GridMinColumn, string> = {
  narrow: "fd-grid-narrow",
  medium: "fd-grid-medium",
  wide: "fd-grid-wide",
};

/**
 * What a grid holds. Give it `columns` or `minColumn`. There is no way to add
 * classes or styles.
 */
export type GridOptions<M, R, E, N, Tag extends string, C extends ReadonlyArray<unknown>> = {
  /** One cell each, in reading order. */
  readonly children: C;
  /** The space between cells. Defaults to `medium`. */
  readonly gap?: Gap | undefined;
  /**
   * The element to draw on, when a `div` isn't enough: `h.ul`, a `form` with
   * its submit handler, a named `section`. Give it no class or style.
   */
  readonly element?: Html.Element<M, R, E, N, Tag> | undefined;
} & (
  | {
      /** Keeps this many columns on every screen, so use it only for short content. */
      readonly columns: GridColumns;
      readonly minColumn?: never;
    }
  | {
      /**
       * Fits as many columns of at least this width as there is room for, and
       * one when there is room for less.
       */
      readonly minColumn: GridMinColumn;
      readonly columns?: never;
    }
);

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
  const columns =
    options.columns === undefined ? fitted[options.minColumn] : counts[options.columns];

  const classes = `grid list-none *:min-w-0 ${columns} ${gapClasses[options.gap ?? "medium"]}`;

  return View.build(
    options.element === undefined ? dress(h.div, classes) : dress(options.element, classes),
    options.children,
  );
};
