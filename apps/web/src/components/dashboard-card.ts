import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import "./dashboard-card.css";

/**
 * Wrap dashboard content in a section named by a distinct visible heading.
 * A direct button or link in the action slot inherits the card's target size.
 * Wrapped actions supply their own sizing and focus styles.
 */
export function DashboardCard<
  M,
  Content extends View.Input<M, unknown>,
  Action extends View.Content<M, unknown> = never,
>(
  h: Html.H<M>,
  {
    title,
    headingId,
    headingLevel = 2,
    content,
    headerAction,
  }: {
    readonly title: string;
    /** A heading ID unique within the document. */
    readonly headingId: string;
    /** Match the surrounding heading hierarchy. Defaults to h2. */
    readonly headingLevel?: 2 | 3 | 4 | 5 | 6 | undefined;
    readonly content: Content;
    /** Render an accessible action with the caller's own label and behavior. */
    readonly headerAction?: Action | undefined;
  },
) {
  return h.section
    .class("fd-dashboard-card")
    .attr("aria-labelledby", headingId)
    .children(
      h.header
        .class("fd-dashboard-card-header")
        .children(
          h[`h${headingLevel}`].class("fd-dashboard-card-title").id(headingId).children(title),
          headerAction && h.div.class("fd-dashboard-card-action").children(headerAction),
        ),
      h.div.class("fd-dashboard-card-content").children(content),
    );
}
