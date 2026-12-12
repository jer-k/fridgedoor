import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button } from "effect/ui/kit";

/**
 * Draws an Orchard button with an accessible label and a decorative, non-interactive icon.
 * Activation sends `onPress` to the parent. A disabled button is removed from the tab order.
 */
export const IconButton = <M, const Icon extends View.Input<M, unknown>>(
  h: Html.H<M>,
  options: {
    readonly label: string;
    readonly icon: Icon;
    readonly onPress: NoInfer<M>;
    readonly disabled?: boolean | undefined;
    /** The parent's toggle state. Keep the label stable as this changes. */
    readonly pressed?: boolean | undefined;
  },
) =>
  Button(h, { props: { disabled: options.disabled }, onPress: options.onPress })
    .class("fd-icon-button")
    .attrs({
      "aria-label": options.label,
      "aria-pressed": options.pressed === undefined ? undefined : `${options.pressed}`,
    })
    .children(
      h.span.class("fd-icon-button__icon").attr("aria-hidden", "true").children(options.icon),
    );
