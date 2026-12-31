import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Icon, type IconGlyph } from "../icon.ts";
import { loaderCircle } from "../icons/loader-circle.ts";

const base =
  "fd-ui-button relative box-border m-0 inline-flex max-w-full items-center justify-center border-solid border-transparent bg-clip-padding text-center font-sans text-action font-semibold appearance-none touch-manipulation select-none tap-transparent transition-press duration-press ease-out focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

const variants = {
  primary: { rest: "bg-accent text-on-accent", hover: "hover:bg-accent-hover" },
  secondary: { rest: "bg-fill text-ink", hover: "hover:bg-fill-hover" },
  quiet: { rest: "bg-transparent text-accent", hover: "hover:bg-fill" },
  danger: { rest: "bg-danger-surface text-danger", hover: "hover:bg-danger-surface-hover" },
};

export type ButtonVariant = keyof typeof variants;

/** Compact actions keep standard sizing when the device can be used by touch. */
export type ButtonSize = "standard" | "compact";

const faceClasses = {
  button:
    "min-h-button-hit min-w-button-hit border-x-0 border-y-button-inset rounded-button-hit px-button-pad-x py-button-pad-y",
  control:
    "min-h-control-hit min-w-control-hit border-x-0 border-y-control-inset rounded-control-hit",
  icon: "size-button-hit min-w-button-hit shrink-0 border-button-inset rounded-button-hit-square p-0",
};

export const buttonClasses = (options: {
  readonly variant?: ButtonVariant | undefined;
  readonly disabled: boolean;
  readonly pending: boolean;
  readonly face?: keyof typeof faceClasses;
  readonly keepsFocus?: boolean;
}): string => {
  const { disabled, pending } = options;
  const variant = variants[options.variant ?? "secondary"];

  return [
    base,
    faceClasses[options.face ?? "control"],
    variant.rest,
    disabled && "cursor-default opacity-50",
    options.keepsFocus === true && "focus-visible:opacity-100",
    pending && "cursor-default",
    !disabled && !pending && `cursor-pointer motion-safe:active:scale-97 ${variant.hover}`,
  ]
    .filter(Boolean)
    .join(" ");
};

const wrapping = (label: string) =>
  /\S{20}/u.test(label) ? "min-w-label wrap-anywhere" : "min-w-label wrap-break-word";

export const ButtonLabel = <M>(
  h: Html.H<M>,
  options: {
    readonly label: string;
    readonly icon?: IconGlyph | undefined;
    readonly trailingIcon?: IconGlyph | undefined;
    readonly hidden?: boolean | undefined;
  },
): View.Element<M> => {
  const { hidden, icon, label, trailingIcon } = options;

  return View.build(
    h.span
      .class("inline-flex min-w-0 max-w-full items-center justify-center gap-icon")
      .class((icon !== undefined || trailingIcon !== undefined) && "text-start")
      .class(hidden === true && "opacity-0"),
    [
      icon !== undefined && Icon(h, { icon, size: "control" }),
      h.span.class(wrapping(label)).children(label),
      trailingIcon !== undefined && Icon(h, { icon: trailingIcon, size: "control" }),
    ],
  );
};

export const ButtonSpinner = <M>(h: Html.H<M>): View.Element<M> =>
  View.build(h.span.class("absolute inset-0 flex items-center justify-center"), [
    h.span
      .class("flex motion-safe:animate-spin motion-reduce:animate-busy")
      .children(Icon(h, { icon: loaderCircle, size: "control" })),
  ]);
