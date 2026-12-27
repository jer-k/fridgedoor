import { SecureRandom } from "effect/crypto";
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
import "./button.css";

export type { ButtonVariant } from "./internal/button-look.ts";

/** Every button variant, for showcases and controls. */
export const buttonVariants: ReadonlyArray<ButtonVariant> = [
  "primary",
  "secondary",
  "quiet",
  "danger",
];

/**
 * A focused disabled button isn't faded as a whole, so its focus ring stays at
 * full strength. Its fill fades here, and `button.css` fades its label.
 * That file also turns off transitions, so focus shows no bright frame.
 */
const focusedDisabledFill: Record<ButtonVariant, string> = {
  primary: "focus-visible:bg-accent/50",
  secondary: "focus-visible:bg-fill/50",
  quiet: "",
  danger: "focus-visible:bg-danger-surface/50",
};

/** A Button or IconButton part that allocates a fresh draft ID on activation. */
export const pressWithId =
  <M>(pressed: (id: string) => NoInfer<M>) =>
  (element: ButtonElement<M>) =>
    element.on("click", () => pressed(SecureRandom.uuidV4Unsafe()));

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
  /**
   * A disabled button is dimmed and does nothing: it sends no press, submits
   * and resets no form, and its `part` doesn't act. It stays focusable and in
   * the tab order, so focus isn't lost when a press disables it.
   */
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
      /** ID of the mounted disclosure or the panel a submit button takes you to. */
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
  | ({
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
    } & (
      | { readonly opensDialog?: false; readonly controls?: never }
      | { readonly opensDialog: true; readonly controls?: string | undefined }
    ))
);

/** Drops what a finished button does on an event, whether it or a kit part on it would act. */
const silence = <M, R>(element: ButtonElement<M, R>): ButtonElement<M, R> =>
  View.withFields(element, {
    handlers: {},
    eventOptions: {},
    owned: element.owned.map((layer) => ({ ...layer, handlers: {}, eventOptions: {} })),
  });

/**
 * Applies a part to a disabled button, keeping what it says and dropping what
 * it does: the button stays focusable, so it still receives the events a part
 * answers. The part reads `disabled`, which the kit's button swaps for
 * `aria-disabled`.
 *
 * `forward` hooks run last set first. So the part's own hook runs before the
 * silence, and the kit's button cancels presses after it.
 */
const disabledPart = <M, R>(
  h: Html.H<M>,
  bare: ButtonElement<M>,
  part: (element: ButtonElement<M>) => ButtonElement<M, R>,
): ButtonElement<M, R> =>
  part(
    KitButton(h, {
      element: bare,
      props: { disabled: true, focusableWhenDisabled: true },
    }).forward(silence),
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

  const classes = [
    buttonClasses({ variant: options.variant, disabled, pending }),
    "px-inset",
    disabled && "fd-button-disabled focus-visible:opacity-100",
    disabled && focusedDisabledFill[options.variant ?? "secondary"],
  ]
    .filter(Boolean)
    .join(" ");

  let bare: ButtonElement<M> = h.button.forward((node) => node.attr("class", classes));

  if (id !== undefined) bare = bare.id(id);

  if (key !== undefined) bare = bare.key(key);

  if (describedBy !== undefined) bare = bare.attr("aria-describedby", describedBy);

  if (disabled) bare = bare.disabled(true);

  let button: ButtonElement<M, R> =
    options.part !== undefined && disabled
      ? disabledPart(h, bare, options.part)
      : KitButton(h, {
          element: options.part === undefined ? bare : options.part(bare),
          props: {
            disabled: disabled || pending,
            focusableWhenDisabled: disabled || pending,
            type: options.type,
          },
          onPress: options.onPress,
        });

  if (options.expanded !== undefined)
    button = button.attr("aria-expanded", options.expanded ? "true" : "false");

  if (options.controls !== undefined) button = button.attr("aria-controls", options.controls);

  if (options.opensDialog === true) button = button.attr("aria-haspopup", "dialog");

  if (accessibleLabel !== undefined) button = button.attr("aria-label", accessibleLabel);

  if (pending) button = button.attr("aria-busy", "true");

  if (ref !== undefined) button = button.ref(ref);

  return View.build(button, [
    ButtonLabel(h, { label, icon, trailingIcon, hidden: pending }),
    pending && ButtonSpinner(h),
  ]);
};
