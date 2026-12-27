import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { dress, gapClasses, type Gap } from "./internal/piece.ts";

export { gaps, type Gap } from "./internal/piece.ts";

/** What a stack holds. There is no way to add classes or styles. */
export interface StackOptions<M, R, E, N, Tag extends string, C extends ReadonlyArray<unknown>> {
  /** Drawn top to bottom, each as wide as the stack. */
  readonly children: C;
  /** The space between children. Defaults to `medium`. */
  readonly gap?: Gap | undefined;
  /**
   * The element to draw on, when a `div` isn't enough: `h.ul`, a `form` with
   * its submit handler, a named `section`. Give it no class or style.
   */
  readonly element?: Html.Element<M, R, E, N, Tag> | undefined;
}

/**
 * Children in one column, with one gap between them. Use it instead of page CSS
 * that only stacks things. The space around it belongs to whatever holds it.
 */
export const Stack = <
  M,
  S,
  const C extends ReadonlyArray<View.Input<M, S>>,
  R = never,
  E = never,
  N = never,
  Tag extends string = string,
>(
  h: Html.H<M>,
  options: StackOptions<M, R, E, N, Tag, C>,
): View.Element<M, NoInfer<R | View.Requirements<C[number]>>> => {
  const classes = `flex list-none flex-col ${gapClasses[options.gap ?? "medium"]}`;

  return View.build(
    options.element === undefined ? dress(h.div, classes) : dress(options.element, classes),
    options.children,
  );
};
