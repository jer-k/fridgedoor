import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Heading } from "./ui/heading.ts";
import { PageHeader } from "./ui/page-header.ts";
import { Row } from "./ui/row.ts";
import { Stack } from "./ui/stack.ts";
import { Text } from "./ui/text.ts";

/** Content for an Orchard dashboard or list section heading. */
export interface SectionHeaderOptions<Msg, ActionRequirements = never> {
  readonly title: string;
  readonly level: 1 | 2 | 3 | 4 | 5 | 6;
  /** Set this when the containing section uses `aria-labelledby`. */
  readonly headingId?: string;
  /** Localized supporting text or a formatted count such as “0 chores”. */
  readonly secondary?: string;
  readonly action?: View.Element<Msg, ActionRequirements> | undefined;
}

/** Renders a native heading, followed in reading order by its metadata and action. */
export function SectionHeader<Msg, ActionRequirements = never>(
  h: Html.H<Msg>,
  { title, level, headingId, secondary, action }: SectionHeaderOptions<Msg, ActionRequirements>,
) {
  if (level === 1) {
    return PageHeader(h, {
      title,
      id: headingId,
      subtitle: secondary || undefined,
      actions: [action],
    });
  }

  return Row(h, {
    grow: "first",
    justify: "end",
    children: [
      Stack(h, {
        gap: "xsmall",
        children: [
          Heading(h, { level, id: headingId, children: [title] }),
          secondary && Text(h, { tone: "muted", size: "caption", children: [secondary] }),
        ],
      }),
      action,
    ],
  });
}
