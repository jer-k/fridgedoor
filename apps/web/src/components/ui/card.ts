import { View } from "effect/ui";
import type { Html } from "effect/ui/html";

/**
 * What a card holds. With a `title` it is a named section with a heading, and
 * may have one header `action`. There is no way to add classes or styles.
 */
export type CardOptions<M, R, C extends View.Children<M>> = {
  /** Stacked top to bottom in one column. */
  readonly children: C;
} & (
  | {
      /** The visible heading, which also names the section. */
      readonly title: string;
      /** Match the surrounding heading hierarchy. Defaults to 2. */
      readonly headingLevel?: 2 | 3 | 4 | 5 | 6 | undefined;
      /** A programmatic focus target outside the Tab order. */
      readonly titleRef?: Parameters<Html.H<M>["h2"]["ref"]>[0] | undefined;
      /** One quiet control beside the title, such as an "Edit" button. */
      readonly action?: View.Element<M, R> | undefined;
    }
  | {
      readonly title?: undefined;
      readonly headingLevel?: never;
      readonly titleRef?: never;
      readonly action?: never;
    }
);

const surface =
  "box-border m-0 grid min-w-0 grid-cols-1 content-start gap-3 rounded-card border border-line bg-surface p-4 font-sans text-body font-normal text-ink wrap-break-word";

/**
 * A surface that groups related content, such as tonight's chores. Give it a
 * `title` when the group deserves a heading and a landmark; leave it out for a
 * plain box. A card is not clickable.
 */
export const Card = <M, const C extends View.Children<M>, R = never>(
  h: Html.H<M>,
  options: CardOptions<M, R, C>,
): View.Element<M, R | View.Requirements<C[number]>> => {
  const { action, children, headingLevel = 2, title, titleRef } = options;

  const root =
    title === undefined ? h.div.class(surface) : h.section.class(surface).attr("aria-label", title);

  const heading = () => {
    const element = h[`h${headingLevel}`].class(
      "m-0 min-w-0 flex-1 basis-28 py-0.5 font-serif text-heading font-heading text-ink",
    );

    return titleRef === undefined
      ? element
      : element
          .ref(titleRef)
          .attr("tabindex", "-1")
          .class(
            "rounded-inner focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
          );
  };

  const header =
    title !== undefined &&
    h.div
      .class("flex min-w-0 flex-wrap items-center gap-3")
      .children(
        heading().children(title),
        action !== undefined &&
          h.div.class("-my-2 ms-auto flex min-w-0 max-w-full").children(action),
      );

  return View.build(root, [header, children]);
};
