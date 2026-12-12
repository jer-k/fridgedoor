import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import "./section-header.css";

/** Content for an Orchard dashboard or list section heading. */
export interface SectionHeaderOptions<Msg, ActionRequirements = never> {
  readonly title: string;
  readonly level: 1 | 2 | 3 | 4 | 5 | 6;
  /** Set this when the containing section uses `aria-labelledby`. */
  readonly headingId?: string;
  /** Localized supporting text or a formatted count such as “0 chores”. */
  readonly secondary?: string;
  /** A direct button or link inherits the target size. Give wrapped controls their own sizing and accessible name. */
  readonly action?: View.Content<Msg, ActionRequirements> | undefined;
}

/** Renders a native heading, followed in reading order by its metadata and action. */
export function SectionHeader<Msg, ActionRequirements = never>(
  h: Html.H<Msg>,
  { title, level, headingId, secondary, action }: SectionHeaderOptions<Msg, ActionRequirements>,
) {
  return h.div
    .class("section-header")
    .children(
      h.div
        .class("section-header__text")
        .children(
          h[`h${level}`].class("section-header__title").attr("id", headingId).children(title),
          secondary ? h.p.class("section-header__secondary").children(secondary) : null,
        ),
      action === undefined ? null : h.div.class("section-header__action").children(action),
    );
}
