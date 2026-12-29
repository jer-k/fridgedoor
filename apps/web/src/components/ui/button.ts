import { SecureRandom } from "effect/crypto";
import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button as KitButton, type ButtonElement } from "effect/ui/kit";
import type { IconGlyph } from "./icon.ts";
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

export type ButtonOptions<M, R, Label extends string> = {
  readonly label: Label;
  readonly variant?: ButtonVariant | undefined;
  readonly size?: ButtonSize | undefined;
  readonly icon?: IconGlyph | undefined;
  readonly trailingIcon?: IconGlyph | undefined;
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
      readonly pending?: boolean | undefined;
      readonly expanded?: boolean | undefined;
      readonly controls?: string | undefined;
      readonly opensDialog?: boolean | undefined;
      readonly part?: never;
    }
  | ({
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

export const Button = <M, const Label extends string, R = never>(
  h: Html.H<M>,
  options: ButtonOptions<M, R, Label>,
): View.Element<M, R> => {
  const { accessibleLabel, describedBy, icon, id, key, label, ref, trailingIcon } = options;

  const pending = options.pending === true;
  const disabled = options.disabled === true && !pending;

  const look = buttonClasses({ variant: options.variant, disabled, pending });
  const classes = `${look} px-control-pad-x py-control-pad-y`;

  let bare: ButtonElement<M> = h.button.forward((node) => node.attr("class", classes));

  if (options.size !== undefined) bare = bare.attr("data-control-size", options.size);

  if (id !== undefined) bare = bare.id(id);

  if (key !== undefined) bare = bare.key(key);

  if (describedBy !== undefined) bare = bare.attr("aria-describedby", describedBy);

  if (disabled) bare = bare.disabled(true);

  let button: ButtonElement<M, R> =
    options.part !== undefined && disabled
      ? disabledPart(h, bare, options.part, false)
      : KitButton(h, {
          element: options.part === undefined ? bare : options.part(bare),
          props: {
            disabled: disabled || pending,
            focusableWhenDisabled: pending,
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
