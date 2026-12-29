import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button as KitButton, type ButtonElement } from "effect/ui/kit";
import { Icon, type IconGlyph } from "./icon.ts";
import {
  buttonClasses,
  ButtonSpinner,
  type ButtonSize,
  type ButtonVariant,
} from "./internal/button-look.ts";
import { disabledPart } from "./internal/disabled-part.ts";

export type { ButtonSize, ButtonVariant } from "./internal/button-look.ts";

export type IconButtonOptions<M, R> = {
  readonly label: string;
  readonly icon: IconGlyph;
  readonly variant?: ButtonVariant | undefined;
  readonly size?: ButtonSize | undefined;
  readonly disabled?: boolean | undefined;
  readonly describedBy?: string | undefined;
  readonly id?: string | undefined;
  readonly key?: string | undefined;
  readonly ref?: Parameters<Html.H<M>["button"]["ref"]>[0] | undefined;
  readonly keepFocusWhenDisabled?: boolean | undefined;
} & (
  | {
      readonly onPress?: NoInfer<M> | undefined;
      readonly type?: "button" | "submit" | "reset" | undefined;
      readonly pending?: boolean | undefined;
      readonly expanded?: boolean | undefined;
      readonly controls?: string | undefined;
      readonly opensDialog?: boolean | undefined;
      readonly part?: never;
    }
  | {
      readonly part: (element: ButtonElement<M>) => ButtonElement<M, R>;
      readonly onPress?: never;
      readonly type?: never;
      readonly pending?: never;
      readonly expanded?: never;
      readonly controls?: never;
      readonly opensDialog?: never;
    }
);

const focusableDisabled = "focus-visible:opacity-100";

const focusableDisabledIcon = "flex in-focus-visible:opacity-50";

export const IconButton = <M, R = never>(
  h: Html.H<M>,
  options: IconButtonOptions<M, R>,
): View.Element<M, R> => {
  const { describedBy, icon, id, key, label, ref } = options;

  const pending = options.pending === true;
  const disabled = options.disabled === true && !pending;
  const keepsFocus = disabled && options.keepFocusWhenDisabled === true;

  const classes = [
    buttonClasses({ variant: options.variant, disabled, pending, iconOnly: true }),
    "fd-ui-icon-button size-icon-button shrink-0 p-0",
    keepsFocus && focusableDisabled,
  ]
    .filter(Boolean)
    .join(" ");

  let bare: ButtonElement<M> = h.button.forward((node) => node.attr("class", classes));

  if (options.size !== undefined) bare = bare.attr("data-control-size", options.size);

  if (id !== undefined) bare = bare.id(id);

  if (key !== undefined) bare = bare.key(key);

  if (describedBy !== undefined) bare = bare.attr("aria-describedby", describedBy);

  if (disabled) bare = bare.disabled(true);

  let button: ButtonElement<M, R> = (
    options.part !== undefined && disabled
      ? disabledPart(h, bare, options.part, keepsFocus)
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

  const glyph = Icon(h, { icon, size: "control" });

  return View.build(button, [
    pending
      ? ButtonSpinner(h)
      : keepsFocus
        ? h.span.class(focusableDisabledIcon).children(glyph)
        : glyph,
  ]);
};
