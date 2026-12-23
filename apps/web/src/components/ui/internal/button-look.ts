import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Icon, type IconGlyph } from "../icon.ts";
import { loaderCircle } from "../icons/loader-circle.ts";

const base =
  "relative box-border m-0 inline-flex max-w-full min-h-target items-center justify-center rounded-control border border-transparent py-2 text-center font-sans text-body font-semibold appearance-none touch-manipulation select-none tap-transparent transition-press duration-press ease-out focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

const variants = {
  primary: { rest: "bg-accent text-on-accent", hover: "hover:bg-accent-hover" },
  secondary: { rest: "bg-fill text-ink", hover: "hover:bg-fill-hover" },
  quiet: { rest: "bg-transparent text-accent", hover: "hover:bg-fill" },
  danger: { rest: "bg-danger-surface text-danger", hover: "hover:bg-danger-surface-hover" },
};

/** How much a button stands out, from the page's main action to a destructive one. */
export type ButtonVariant = keyof typeof variants;

/**
 * The look and press feedback shared by everything drawn as a button. Each
 * component adds its own inline size or padding.
 */
export const buttonClasses = (options: {
  readonly variant?: ButtonVariant | undefined;
  readonly disabled: boolean;
  readonly pending: boolean;
}): string => {
  const { disabled, pending } = options;
  const variant = variants[options.variant ?? "secondary"];

  return [
    base,
    variant.rest,
    disabled && "cursor-default opacity-50",
    pending && "cursor-default",
    !disabled && !pending && `cursor-pointer motion-safe:active:scale-97 ${variant.hover}`,
  ]
    .filter(Boolean)
    .join(" ");
};

/**
 * An ordinary word never splits. A label with a very long unbroken one may
 * break anywhere, so it can't widen a grid or flex track.
 */
const wrapping = (label: string) =>
  /\S{20}/u.test(label) ? "min-w-label wrap-anywhere" : "min-w-label wrap-break-word";

/** A button's text with its icons. `hidden` keeps its space under a spinner. */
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
      icon !== undefined && Icon(h, { icon }),
      h.span.class(wrapping(label)).children(label),
      trailingIcon !== undefined && Icon(h, { icon: trailingIcon }),
    ],
  );
};

/** Covers a button's contents while its work runs. */
export const ButtonSpinner = <M>(h: Html.H<M>): View.Element<M> =>
  View.build(h.span.class("absolute inset-0 flex items-center justify-center"), [
    h.span
      .class("flex motion-safe:animate-spin motion-reduce:animate-busy")
      .children(Icon(h, { icon: loaderCircle })),
  ]);
