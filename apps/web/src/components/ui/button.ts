import { SecureRandom } from "effect/crypto";
import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button as KitButton, type ButtonElement } from "effect/ui/kit";
import { Icon, type IconGlyph } from "./icon.ts";
import {
  buttonClasses,
  ButtonLabel,
  ButtonSpinner,
  type ButtonSize,
  type ButtonVariant,
} from "./internal/button-look.ts";
import { disabledPart } from "./internal/disabled-part.ts";

export type { ButtonSize, ButtonVariant } from "./internal/button-look.ts";

export const buttonVariants: ReadonlyArray<ButtonVariant> = [
  "primary",
  "secondary",
  "quiet",
  "danger",
];

export const pressWithId =
  <M>(pressed: (id: string) => NoInfer<M>) =>
  (element: ButtonElement<M>) =>
    element.on("click", () => pressed(SecureRandom.uuidV4Unsafe()));

type CommonOptions<Label extends string> = {
  readonly label: Label;
  readonly size?: ButtonSize | undefined;
  readonly describedBy?: string | undefined;
  readonly id?: string | undefined;
  readonly key?: string | undefined;
};

type TextOptions<Label extends string> = {
  readonly iconOnly?: false | undefined;
  readonly icon?: IconGlyph | undefined;
  readonly trailingIcon?: IconGlyph | undefined;
  readonly accessibleLabel?: `${string}${NoInfer<Label>}${string}` | undefined;
  readonly keepFocusWhenDisabled?: never;
};

type IconOnlyOptions = {
  readonly iconOnly: true;
  readonly icon: IconGlyph;
  readonly trailingIcon?: never;
  readonly accessibleLabel?: never;
  readonly keepFocusWhenDisabled?: boolean | undefined;
};

type DialogPartOptions =
  | { readonly opensDialog?: false; readonly controls?: never }
  | { readonly opensDialog: true; readonly controls?: string | undefined };

type NativeOptions<M, R, Label extends string> = {
  readonly href?: never;
  readonly newTab?: never;
  readonly variant?: ButtonVariant | undefined;
  readonly disabled?: boolean | undefined;
  readonly ref?: Parameters<Html.H<M>["button"]["ref"]>[0] | undefined;
} & (
  | ((TextOptions<Label> | IconOnlyOptions) & {
      readonly onPress?: NoInfer<M> | undefined;
      readonly type?: "button" | "submit" | "reset" | undefined;
      readonly pending?: boolean | undefined;
      readonly expanded?: boolean | undefined;
      readonly controls?: string | undefined;
      readonly opensDialog?: boolean | undefined;
      readonly part?: never;
    })
  | ({
      readonly part: (element: ButtonElement<M>) => ButtonElement<M, R>;
      readonly onPress?: never;
      readonly type?: never;
      readonly pending?: never;
      readonly expanded?: never;
    } & (
      | (TextOptions<Label> & DialogPartOptions)
      | (IconOnlyOptions & { readonly opensDialog?: never; readonly controls?: never })
    ))
);

type LinkOptions<M, Label extends string> = TextOptions<Label> & {
  readonly href: string;
  /** Opens a new tab and adds that information to the accessible name. */
  readonly newTab?: boolean | undefined;
  readonly variant?: Exclude<ButtonVariant, "danger"> | undefined;
  readonly ref?: Parameters<Html.H<M>["a"]["ref"]>[0] | undefined;
  readonly disabled?: never;
  readonly pending?: never;
  readonly onPress?: never;
  readonly type?: never;
  readonly part?: never;
  readonly expanded?: never;
  readonly controls?: never;
  readonly opensDialog?: never;
};

export type ButtonOptions<M, R, Label extends string> = CommonOptions<Label> &
  (NativeOptions<M, R, Label> | LinkOptions<M, Label>);

/** An action button or, with `href`, a native link with the same styling. */
export const Button = <M, const Label extends string, R = never>(
  h: Html.H<M>,
  options: ButtonOptions<M, R, Label>,
): View.Element<M, R> => {
  const { accessibleLabel, describedBy, iconOnly, id, key, label, size } = options;
  const pending = options.pending === true;
  const disabled = options.disabled === true && !pending;
  const keepsFocus = disabled && options.keepFocusWhenDisabled === true;

  const classes = buttonClasses({
    variant: options.variant,
    disabled,
    pending,
    face: iconOnly === true ? "icon" : "button",
    keepsFocus,
  });

  const attributes = {
    id,
    "aria-describedby": describedBy,
    "data-control-size": size,
    "data-icon-only": iconOnly === true ? "" : undefined,
  };

  if (options.href !== undefined) {
    const { href, newTab, ref } = options;

    let link = h.a.class(`${classes} no-underline not-italic normal-case`).attrs({
      ...attributes,
      href,
      draggable: "false",
      target: newTab === true ? "_blank" : undefined,
      rel: newTab === true ? "noopener noreferrer" : undefined,
      "aria-label":
        newTab === true ? `${accessibleLabel ?? label}, opens in a new tab` : accessibleLabel,
    });

    if (key !== undefined) link = link.key(key);

    if (ref !== undefined) link = link.ref(ref);

    return View.build(link, [ButtonLabel(h, options)]);
  }

  const { ref } = options;

  let bare: ButtonElement<M> = h.button
    .attrs(attributes)
    .forward((node) => node.attr("class", classes));

  if (key !== undefined) bare = bare.key(key);

  if (disabled) bare = bare.disabled(true);

  let button: ButtonElement<M, R> =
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
        });

  if (options.expanded !== undefined)
    button = button.attr("aria-expanded", options.expanded ? "true" : "false");

  if (options.controls !== undefined) button = button.attr("aria-controls", options.controls);

  if (options.opensDialog === true) button = button.attr("aria-haspopup", "dialog");

  const name = iconOnly === true ? label : accessibleLabel;

  if (name !== undefined) button = button.attr("aria-label", name);

  if (pending) button = button.attr("aria-busy", "true");

  if (ref !== undefined) button = button.ref(ref);

  if (options.iconOnly === true) {
    const glyph = Icon(h, { icon: options.icon, size: "control" });

    return View.build(button, [
      pending
        ? ButtonSpinner(h)
        : keepsFocus
          ? h.span.class("flex in-focus-visible:opacity-50").children(glyph)
          : glyph,
    ]);
  }

  return View.build(button, [
    ButtonLabel(h, { ...options, hidden: pending }),
    pending && ButtonSpinner(h),
  ]);
};
