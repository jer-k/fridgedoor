import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { dress, gapClasses, type Gap } from "./internal/piece.ts";

export { gaps, type Gap } from "./internal/piece.ts";

/** How a row's children line up from top to bottom. */
export type RowAlign = "center" | "start" | "baseline";

/** Where a row's children sit from side to side. */
export type RowJustify = "start" | "between" | "end";

/** Every alignment, for showcases and controls. */
export const rowAligns: ReadonlyArray<RowAlign> = ["center", "start", "baseline"];

/** Every justification, for showcases and controls. */
export const rowJustifies: ReadonlyArray<RowJustify> = ["start", "between", "end"];

const aligns: Record<RowAlign, string> = {
  center: "items-center",
  start: "items-start",
  baseline: "items-baseline",
};

const justifications: Record<RowJustify, string> = {
  start: "justify-start",
  between: "justify-between",
  end: "justify-end",
};

const growing = {
  first: "*:first:min-w-auto *:first:flex-1 *:first:basis-28",
  last: "*:last:min-w-auto *:last:flex-1 *:last:basis-16",
};

/** What a row holds. There is no way to add classes or styles. */
export interface RowOptions<M, R, E, N, Tag extends string, C extends ReadonlyArray<unknown>> {
  /** Drawn side by side in reading order, moving to a new line when they don't fit. */
  readonly children: C;
  /** The space between children, and between lines. Defaults to `medium`. */
  readonly gap?: Gap | undefined;
  /** Use `baseline` for text of different sizes, and `start` beside text that wraps. Defaults to `center`. */
  readonly align?: RowAlign | undefined;
  /** Use `between` to push two groups apart, and `end` for trailing actions. Defaults to `start`. */
  readonly justify?: RowJustify | undefined;
  /**
   * Lets the first or last child element take the free space and shrink, as
   * with text before a button. It stays at least as wide as its longest word,
   * up to the row. A growing first child is also at least 7rem, and a growing
   * last child 4rem, before what's beside them moves to another line.
   */
  readonly grow?: "first" | "last" | undefined;
  /**
   * The element to draw on, when a `div` isn't enough: `h.li`, a `form` with
   * its submit handler, a named `section`. Give it no class or style.
   */
  readonly element?: Html.Element<M, R, E, N, Tag> | undefined;
}

/**
 * Children side by side. Use it instead of page CSS that only puts things in a
 * line, such as a name and its button. No child is wider than the row.
 */
export const Row = <
  M,
  S,
  const C extends ReadonlyArray<View.Input<M, S>>,
  R = never,
  E = never,
  N = never,
  Tag extends string = string,
>(
  h: Html.H<M>,
  options: RowOptions<M, R, E, N, Tag, C>,
): View.Element<M, NoInfer<R | View.Requirements<C[number]>>> => {
  const classes = [
    "flex list-none flex-row flex-wrap *:max-w-full",
    gapClasses[options.gap ?? "medium"],
    aligns[options.align ?? "center"],
    justifications[options.justify ?? "start"],
    options.grow !== undefined && growing[options.grow],
  ]
    .filter(Boolean)
    .join(" ");

  return View.build(
    options.element === undefined ? dress(h.div, classes) : dress(options.element, classes),
    options.children,
  );
};
