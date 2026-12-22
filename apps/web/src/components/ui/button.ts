import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button as KitButton, type ButtonElement } from "effect/ui/kit";
import { Icon, type IconGlyph } from "./icon.ts";
import { loaderCircle } from "./icons/loader-circle.ts";

const base =
  "relative box-border m-0 inline-flex max-w-full min-h-target items-center justify-center rounded-control border border-transparent px-inset py-2 text-center font-sans text-body font-semibold appearance-none touch-manipulation select-none tap-transparent transition-press duration-press ease-out focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

const variants = {
  primary: { rest: "bg-accent text-on-accent", hover: "hover:bg-accent-hover" },
  secondary: { rest: "bg-fill text-ink", hover: "hover:bg-fill-hover" },
  quiet: { rest: "bg-transparent text-accent", hover: "hover:bg-fill" },
  danger: { rest: "bg-danger-surface text-danger", hover: "hover:bg-danger-surface-hover" },
};

/** How much a button stands out, from the page's main action to a destructive one. */
export type ButtonVariant = keyof typeof variants;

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
    }
);

/**
 * An ordinary word never splits. A label with a very long unbroken one may
 * break anywhere, so it can't widen a grid or flex track.
 */
const wrapping = (label: string) =>
  /\S{20}/u.test(label) ? "min-w-label wrap-anywhere" : "min-w-label wrap-break-word";

const spinner = <M>(h: Html.H<M>) =>
  h.span
    .class("absolute inset-0 flex items-center justify-center")
    .children(
      h.span
        .class("flex motion-safe:animate-spin motion-reduce:animate-busy")
        .children(Icon(h, { icon: loaderCircle })),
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

  if (
    accessibleLabel !== undefined &&
    !accessibleLabel.toLowerCase().includes(label.toLowerCase())
  ) {
    throw new Error(
      `Button: accessibleLabel "${accessibleLabel}" must contain the visible label "${label}"`,
    );
  }

  const text: string = label;
  const pending = options.pending === true;
  const disabled = options.disabled === true && !pending;
  const variant = variants[options.variant ?? "secondary"];

  const classes = [
    base,
    variant.rest,
    disabled && "cursor-default opacity-50",
    pending && "cursor-default",
    !disabled && !pending && `cursor-pointer motion-safe:active:scale-97 ${variant.hover}`,
  ]
    .filter(Boolean)
    .join(" ");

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

  if (accessibleLabel !== undefined) button = button.attr("aria-label", accessibleLabel);

  if (pending) button = button.attr("aria-busy", "true");

  if (ref !== undefined) button = button.ref(ref);

  return View.build(button, [
    h.span
      .class("inline-flex min-w-0 max-w-full items-center justify-center gap-icon")
      .class(pending && "opacity-0")
      .children(
        icon !== undefined && Icon(h, { icon }),
        h.span.class(wrapping(text)).children(text),
        trailingIcon !== undefined && Icon(h, { icon: trailingIcon }),
      ),
    pending && spinner(h),
  ]);
};
