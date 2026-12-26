import { View } from "effect/ui";
import type { Html } from "effect/ui/html";

/** What is read out. There is no way to add classes or styles. */
export interface HiddenTextOptions<
  M,
  R,
  E,
  N,
  Tag extends string,
  C extends ReadonlyArray<unknown>,
> {
  /** The words. */
  readonly children: C;
  /**
   * The element to draw on, when a `div` isn't right: `h.span` inside a line
   * of text, or a `p` with `role="status"`. Give it no class or style.
   */
  readonly element?: Html.Element<M, R, E, N, Tag> | undefined;
}

/**
 * Text that screen readers hear and nobody sees, such as a status message or
 * the name of a column. It takes no room. For a live message, give the element
 * `role="status"`, draw it all the time and change only its words.
 *
 * ```ts
 * HiddenText(h, { element: h.p.attr("role", "status"), children: [model.announcement] });
 * ```
 */
export const HiddenText = <
  M,
  S,
  const C extends ReadonlyArray<View.Input<M, S>>,
  R = never,
  E = never,
  N = never,
  Tag extends string = string,
>(
  h: Html.H<M>,
  options: HiddenTextOptions<M, R, E, N, Tag, C>,
): View.Element<M, NoInfer<R | View.Requirements<C[number]>>> => {
  const classes = "sr-only";

  return View.build(
    options.element === undefined
      ? h.div.attr("class", classes)
      : options.element.attr("class", classes),
    options.children,
  );
};
