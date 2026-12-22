import { View } from "effect/ui";
import type { Html } from "effect/ui/html";

/**
 * What a section names and holds. It draws no surface, so put surfaces in
 * `children`. The space around it belongs to the page.
 */
export interface SectionOptions<M, C extends View.Children<M>, R = never> {
  /** The visible heading, which also names the landmark. */
  readonly title: string;
  /** A short plain line under the title, such as "24 saved". */
  readonly detail?: string | undefined;
  /** The heading's rank in the page outline. Defaults to 2. */
  readonly headingLevel?: 2 | 3 | 4 | 5 | 6 | undefined;
  /** One control for the whole section. */
  readonly action?: View.Content<M, R> | undefined;
  /** Cards or lists, stacked in one column. */
  readonly children: C;
}

/**
 * A named part of a page that holds cards or lists. Use it under a page's
 * title to group them; use a card when the group needs its own surface.
 */
export const Section = <M, const C extends View.Children<M>, R = never>(
  h: Html.H<M>,
  options: SectionOptions<M, C, R>,
): View.Element<M, R | View.Requirements<C[number]>> => {
  const { action, children, detail, title } = options;
  const hasAction = action !== undefined;
  const overhang = hasAction && detail === undefined;

  const root = h.section
    .class(
      "m-0 box-border flex min-w-0 flex-col gap-3 p-0 text-start font-sans text-body text-ink wrap-break-word",
    )
    .attr("aria-label", title);

  return View.build(root, [
    h.div
      .class("flex min-w-0 flex-wrap items-center gap-x-3")
      .class(overhang ? "gap-y-4" : "gap-y-2")
      .children(
        h.div
          .class("max-w-full min-w-0 grow wrap-anywhere")
          .children(
            h[`h${options.headingLevel ?? 2}`]
              .class("m-0 font-serif text-subtitle font-heading")
              .children(title),
            detail !== undefined &&
              h.p.class("m-0 mt-1 text-caption text-muted tabular-nums").children(detail),
          ),
        hasAction &&
          h.div
            .class("max-w-full min-w-0")
            .class(overhang && "-my-2")
            .children(action),
      ),
    children.length > 0 && h.div.class("flex min-w-0 flex-col gap-4").children(children),
  ]);
};
