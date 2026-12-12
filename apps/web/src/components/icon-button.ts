import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button, Toggle } from "effect/ui/kit";
import "./icon-button.css";

/**
 * Draws an Orchard button with an accessible label and a decorative, non-interactive icon.
 * Use `onPress` for a single action, or pass `pressed` and `onToggle` for a toggle.
 * By default, a disabled button leaves the tab order. An action button may keep focus at a boundary.
 */
export const IconButton = <M, const Icon extends View.Input<M, unknown>>(
  h: Html.H<M>,
  options: {
    readonly label: string;
    readonly icon: Icon;
    readonly disabled?: boolean | undefined;
  } & (
    | {
        readonly onPress: NoInfer<M>;
        readonly focusableWhenDisabled?: boolean | undefined;
        readonly pressed?: never;
        readonly onToggle?: never;
      }
    | {
        /** The parent's toggle state. Keep the label stable as this changes. */
        readonly pressed: boolean;
        /** Maps the requested next pressed state to a message for the parent. */
        readonly onToggle: (pressed: boolean) => NoInfer<M>;
        readonly onPress?: never;
      }
  ),
) => {
  const { disabled, icon, label, pressed } = options;

  const button =
    pressed === undefined
      ? Button(h, {
          props: { disabled, focusableWhenDisabled: options.focusableWhenDisabled },
          onPress: options.onPress,
        })
      : Toggle(h, {
          props: { pressed, disabled },
          onToggle: ({ pressed }) => options.onToggle(pressed),
        });

  return button
    .class("fd-icon-button")
    .attr("aria-label", label)
    .children(h.span.class("fd-icon-button__icon").attr("aria-hidden", "true").children(icon));
};
