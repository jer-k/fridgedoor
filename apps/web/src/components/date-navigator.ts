import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button } from "effect/ui/kit";
import { IconButton } from "./icon-button.ts";
import "./date-navigator.css";

/** The caller's localized labels, navigation boundaries and messages. */
export interface DateNavigatorOptions<M> {
  /** The formatted day or range to display and announce. */
  readonly label: string;
  /** The localized name of the backward action, such as “Previous week”. */
  readonly previousLabel: string;
  /** The localized name of the forward action, such as “Next week”. */
  readonly nextLabel: string;
  /** The localized Today action label. Defaults to “Today”. */
  readonly todayLabel?: string | undefined;
  readonly previousDisabled?: boolean | undefined;
  readonly nextDisabled?: boolean | undefined;
  readonly todayDisabled?: boolean | undefined;
  readonly onPrevious: M;
  readonly onNext: M;
  readonly onToday: M;
  /** An additional action alongside the day controls. */
  readonly action?: View.Content<M>;
}

/** Keep the same button when a press reaches a range boundary. */
function arrowButton<M>(
  h: Html.H<M>,
  direction: "previous" | "next",
  label: string,
  disabled: boolean | undefined,
  onPress: M,
) {
  const icon = h.svg
    .attrs({
      "aria-hidden": "true",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    })
    .children(h.path.attr("d", direction === "previous" ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"));

  return IconButton(h, { icon, label, disabled, focusableWhenDisabled: true, onPress }).class(
    "fd-date-navigator-step",
  );
}

/**
 * Render a controlled date navigation header. The parent handles each press and
 * supplies the new label and boundaries. Disabled buttons retain keyboard focus.
 * The arrows and control order follow the surrounding direction.
 */
export function DateNavigator<M>(h: Html.H<M>, options: DateNavigatorOptions<M>) {
  return h.div.class("fd-date-navigator").children(
    h.h2
      .class("fd-date-navigator-label")
      .attrs({ "aria-live": "polite", "aria-atomic": "true", dir: "auto" })
      .children(options.label),
    h.div.class("fd-date-navigator-controls").children(
      arrowButton(
        h,
        "previous",
        options.previousLabel,
        options.previousDisabled,
        options.onPrevious,
      ),
      arrowButton(h, "next", options.nextLabel, options.nextDisabled, options.onNext),
      Button(h, {
        props: { disabled: options.todayDisabled, focusableWhenDisabled: true },
        onPress: options.onToday,
      })
        .class("fd-date-navigator-today")
        .children(options.todayLabel ?? "Today"),
      options.action,
    ),
  );
}
