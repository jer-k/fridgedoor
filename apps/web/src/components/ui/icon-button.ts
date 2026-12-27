import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button as KitButton, type ButtonElement } from "effect/ui/kit";
import { Icon, type IconGlyph } from "./icon.ts";
import { buttonClasses, ButtonSpinner, type ButtonVariant } from "./internal/button-look.ts";
import { disabledPart } from "./internal/disabled-part.ts";

export type { ButtonVariant } from "./internal/button-look.ts";

/**
 * What an icon button shows and does. There is no way to add classes or
 * styles: choose a `variant`, and let density tokens size it.
 */
export type IconButtonOptions<M, R> = {
  /** The accessible name, such as "Next week". It is never drawn. */
  readonly label: string;
  readonly icon: IconGlyph;
  readonly variant?: ButtonVariant | undefined;
  readonly disabled?: boolean | undefined;
  readonly describedBy?: string | undefined;
  readonly id?: string | undefined;
  readonly key?: string | undefined;
  readonly ref?: Parameters<Html.H<M>["button"]["ref"]>[0] | undefined;
  /**
   * Keeps a disabled button focusable, so focus isn't lost when a press
   * disables it, as on a date arrow that reaches the last date. With `part`,
   * use it for a trigger that can turn off while it has focus or while what it
   * opened is still open: it says `aria-disabled` and its part doesn't act.
   */
  readonly keepFocusWhenDisabled?: boolean | undefined;
} & (
  | {
      readonly onPress?: NoInfer<M> | undefined;
      readonly type?: "button" | "submit" | "reset" | undefined;
      /**
       * Shows a spinner instead of the icon while work runs. The button keeps
       * its size, name and focus, and sends no press.
       */
      readonly pending?: boolean | undefined;
      /** State of the disclosure controlled by this button. */
      readonly expanded?: boolean | undefined;
      /** ID of the controlled element while it is mounted. */
      readonly controls?: string | undefined;
      /**
       * Tells assistive technology that pressing opens a dialog. Use it when
       * `onPress` sends a message that opens one. When the button can be the
       * dialog's own trigger, use `part: dialog.trigger` instead, which says
       * this itself and returns focus on close.
       */
      readonly opensDialog?: boolean | undefined;
      readonly part?: never;
    }
  | {
      /**
       * Makes the button a kit trigger or close button, as in
       * `part: dialog.trigger`. The part handles the press, so there is no
       * `onPress` or `pending`. Classes it sets are replaced.
       */
      readonly part: (element: ButtonElement<M>) => ButtonElement<M, R>;
      readonly onPress?: never;
      readonly type?: never;
      readonly pending?: never;
      readonly expanded?: never;
      readonly controls?: never;
      readonly opensDialog?: never;
    }
);

/** Fades the icon alone while focused, so the focus ring stays at full strength. */
const focusableDisabled = "focus-visible:opacity-100";

const focusableDisabledIcon = "flex in-focus-visible:opacity-50";

/**
 * A square button that shows only an icon, such as "More", "Close" or "Next
 * week". Use it when the icon is familiar on its own, and `Button` when the
 * action needs words. It returns a finished element, so callers cannot chain
 * classes, styles or attributes onto it.
 */
export const IconButton = <M, R = never>(
  h: Html.H<M>,
  options: IconButtonOptions<M, R>,
): View.Element<M, R> => {
  const { describedBy, icon, id, key, label, ref } = options;

  const pending = options.pending === true;
  const disabled = options.disabled === true && !pending;
  const keepsFocus = disabled && options.keepFocusWhenDisabled === true;

  const classes = [
    buttonClasses({ variant: options.variant, disabled, pending }),
    "size-target min-w-target shrink-0 px-0",
    keepsFocus && focusableDisabled,
  ]
    .filter(Boolean)
    .join(" ");

  let bare: ButtonElement<M> = h.button.forward((node) => node.attr("class", classes));

  if (id !== undefined) bare = bare.id(id);

  if (key !== undefined) bare = bare.key(key);

  if (describedBy !== undefined) bare = bare.attr("aria-describedby", describedBy);

  if (disabled) bare = bare.disabled(true);

  let button: ButtonElement<M, R> = (
    options.part !== undefined && keepsFocus
      ? disabledPart(h, bare, options.part)
      : KitButton(h, {
          element: options.part === undefined ? bare : options.part(bare),
          props: {
            disabled: disabled || pending,
            focusableWhenDisabled: pending || options.keepFocusWhenDisabled,
            type: options.type,
          },
          onPress: options.onPress,
        })
  ).attr("aria-label", label);

  if (options.part === undefined) {
    if (options.expanded !== undefined)
      button = button.attr("aria-expanded", options.expanded ? "true" : "false");

    if (options.controls !== undefined) button = button.attr("aria-controls", options.controls);

    if (options.opensDialog === true) button = button.attr("aria-haspopup", "dialog");
  }

  if (pending) button = button.attr("aria-busy", "true");

  if (ref !== undefined) button = button.ref(ref);

  const glyph = Icon(h, { icon, size: 1.25 });

  return View.build(button, [
    pending
      ? ButtonSpinner(h)
      : keepsFocus
        ? h.span.class(focusableDisabledIcon).children(glyph)
        : glyph,
  ]);
};
