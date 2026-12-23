import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button as KitButton, type ButtonElement } from "effect/ui/kit";
import type { IconGlyph } from "./icon.ts";
import {
  buttonClasses,
  ButtonLabel,
  ButtonSpinner,
  type ButtonVariant,
} from "./internal/button-look.ts";

export type { ButtonVariant } from "./internal/button-look.ts";

/** Every button variant, for showcases and controls. */
export const buttonVariants: ReadonlyArray<ButtonVariant> = [
  "primary",
  "secondary",
  "quiet",
  "danger",
];

/**
 * What a button shows and does. There is no way to add classes or styles:
 * choose a `variant`, and let density tokens size it.
 */
export type ButtonOptions<M, R, Label extends string> = {
  /** The visible text. */
  readonly label: Label;
  readonly variant?: ButtonVariant | undefined;
  readonly icon?: IconGlyph | undefined;
  readonly trailingIcon?: IconGlyph | undefined;
  /** A longer name for repeated buttons, such as "Edit Tacos". It must contain `label`. */
  readonly accessibleLabel?: `${string}${NoInfer<Label>}${string}` | undefined;
  readonly disabled?: boolean | undefined;
  readonly describedBy?: string | undefined;
  readonly id?: string | undefined;
  readonly key?: string | undefined;
  readonly ref?: Parameters<Html.H<M>["button"]["ref"]>[0] | undefined;
} & (
  | {
      readonly onPress?: NoInfer<M> | undefined;
      readonly type?: "button" | "submit" | "reset" | undefined;
      /**
       * Shows a spinner over the label while work runs. The button keeps its
       * size, name and focus, and sends no press.
       */
      readonly pending?: boolean | undefined;
      /** State of the disclosure controlled by this button. */
      readonly expanded?: boolean | undefined;
      /** ID of the controlled element while it is mounted. */
      readonly controls?: string | undefined;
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
    }
);

/**
 * The library's button: a native button with an Orchard look, built on the
 * kit's `Button`. It returns a finished element, so callers cannot chain
 * classes, styles or attributes onto it.
 */
export const Button = <M, const Label extends string, R = never>(
  h: Html.H<M>,
  options: ButtonOptions<M, R, Label>,
): View.Element<M, R> => {
  const { accessibleLabel, describedBy, icon, id, key, label, ref, trailingIcon } = options;

  const pending = options.pending === true;
  const disabled = options.disabled === true && !pending;
  const classes = `${buttonClasses({ variant: options.variant, disabled, pending })} px-inset`;

  let bare: ButtonElement<M> = h.button.forward((node) => node.attr("class", classes));

  if (id !== undefined) bare = bare.id(id);

  if (key !== undefined) bare = bare.key(key);

  if (describedBy !== undefined) bare = bare.attr("aria-describedby", describedBy);

  if (disabled) bare = bare.disabled(true);

  let button = KitButton(h, {
    element: options.part === undefined ? bare : options.part(bare),
    props: {
      disabled: disabled || pending,
      focusableWhenDisabled: pending,
      type: options.type,
    },
    onPress: options.onPress,
  });

  if (options.part === undefined) {
    if (options.expanded !== undefined)
      button = button.attr("aria-expanded", options.expanded ? "true" : "false");

    if (options.controls !== undefined) button = button.attr("aria-controls", options.controls);
  }

  if (accessibleLabel !== undefined) button = button.attr("aria-label", accessibleLabel);

  if (pending) button = button.attr("aria-busy", "true");

  if (ref !== undefined) button = button.ref(ref);

  return View.build(button, [
    ButtonLabel(h, { label, icon, trailingIcon, hidden: pending }),
    pending && ButtonSpinner(h),
  ]);
};
