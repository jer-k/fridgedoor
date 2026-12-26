import { View } from "effect/ui";
import type { Html } from "effect/ui/html";

/** The heading's rank in the page outline. `h1` belongs to `PageHeader`. */
export type HeadingLevel = 2 | 3 | 4 | 5 | 6;

/** How large a heading is drawn, whatever its level. */
export type HeadingSize = "heading" | "subtitle";

/** Every level, for showcases and controls. */
export const headingLevels: ReadonlyArray<HeadingLevel> = [2, 3, 4, 5, 6];

/** Every size, for showcases and controls. */
export const headingSizes: ReadonlyArray<HeadingSize> = ["heading", "subtitle"];

const sizes: Record<HeadingSize, string> = {
  heading: "text-heading",
  subtitle: "text-subtitle",
};

/** What a heading says. There is no way to add classes or styles. */
export interface HeadingOptions<C extends ReadonlyArray<unknown>> {
  /** Follow the page's outline, skipping no level. */
  readonly level: HeadingLevel;
  /** Defaults to `heading`. */
  readonly size?: HeadingSize | undefined;
  /** Set it when the page moves focus to this heading, or names something with it. */
  readonly id?: string | undefined;
  /** The heading's words. */
  readonly children: C;
}

/**
 * A serif heading for part of a page. Use `Card` or `Section` with their
 * `title` where they fit, since they name their landmark too.
 */
export const Heading = <M, S, const C extends ReadonlyArray<View.Input<M, S>>>(
  h: Html.H<M>,
  options: HeadingOptions<C>,
): View.Element<M, NoInfer<View.Requirements<C[number]>>> => {
  let heading = h[`h${options.level}`].class(
    `m-0 max-w-full min-w-0 rounded-control font-serif font-heading text-ink wrap-break-word focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus ${sizes[options.size ?? "heading"]}`,
  );

  if (options.id !== undefined) heading = heading.id(options.id).attr("tabindex", "-1");

  return View.build(heading, options.children);
};
