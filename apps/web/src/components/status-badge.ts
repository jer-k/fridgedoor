import type { Html } from "effect/ui/html";
import "./status-badge.css";

/** Visible status text and its optional visual treatment. */
export interface StatusBadgeOptions {
  readonly label: string;
  readonly tone?: "neutral" | "positive" | "warning" | undefined;
  readonly marker?: boolean | undefined;
}

/** Renders a passive status pill. Give it a label that communicates the status on its own. */
export const StatusBadge = <M>(h: Html.H<M>, { label, tone, marker }: StatusBadgeOptions) =>
  h.span
    .class("fd-status-badge")
    .attr("data-tone", tone)
    .children(
      marker && h.span.class("fd-status-badge-marker").attr("aria-hidden", "true"),
      h.bdi(label),
    );
