import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import type { IconGlyph } from "./icon.ts";
import { buttonClasses, ButtonLabel, type ButtonVariant } from "./internal/button-look.ts";

/** How much a link button stands out. There is no `danger`: a link destroys nothing. */
export type LinkButtonVariant = Exclude<ButtonVariant, "danger">;

/** Every link button variant, for showcases and controls. */
export const linkButtonVariants: ReadonlyArray<LinkButtonVariant> = [
  "primary",
  "secondary",
  "quiet",
];

/**
 * Where a link button goes and what it shows. It has no disabled, pending or
 * current state: don't draw a link that can't be followed.
 */
export type LinkButtonOptions<M, Label extends string> = {
  /** The visible text. */
  readonly label: Label;
  /** The destination. For a page of the app, pass `AppRoute.….href()`. */
  readonly href: string;
  readonly variant?: LinkButtonVariant | undefined;
  readonly icon?: IconGlyph | undefined;
  readonly trailingIcon?: IconGlyph | undefined;
  /** A longer name for repeated links, such as "Open Tacos". It must contain `label`. */
  readonly accessibleLabel?: `${string}${NoInfer<Label>}${string}` | undefined;
  /**
   * Opens in a new tab and says so in the accessible name. No icon is added;
   * pass the `external-link` icon as `trailingIcon` to show one.
   */
  readonly newTab?: boolean | undefined;
  readonly describedBy?: string | undefined;
  readonly id?: string | undefined;
  readonly key?: string | undefined;
  readonly ref?: Parameters<Html.H<M>["a"]["ref"]>[0] | undefined;
};

/**
 * A real link drawn like a Button. Use it when pressing goes somewhere, such
 * as "Open tasks", and Button when it does something. It sets no press
 * handler, so the router and the browser treat it as any other link. It can't
 * be dragged, so it behaves like the Button beside it.
 */
export const LinkButton = <M, const Label extends string>(
  h: Html.H<M>,
  options: LinkButtonOptions<M, Label>,
): View.Element<M> => {
  const { accessibleLabel, describedBy, href, icon, id, key, label, ref, trailingIcon } = options;

  const newTab = options.newTab === true;
  const look = buttonClasses({ variant: options.variant, disabled: false, pending: false });

  let link = h.a
    .class(`${look} px-inset no-underline not-italic normal-case`)
    .attrs({ href, draggable: "false" });

  if (newTab) link = link.attrs({ target: "_blank", rel: "noopener noreferrer" });

  if (id !== undefined) link = link.id(id);

  if (key !== undefined) link = link.key(key);

  if (describedBy !== undefined) link = link.attr("aria-describedby", describedBy);

  const name = newTab ? `${accessibleLabel ?? label}, opens in a new tab` : accessibleLabel;

  if (name !== undefined) link = link.attr("aria-label", name);

  if (ref !== undefined) link = link.ref(ref);

  return View.build(link, [ButtonLabel(h, { label, icon, trailingIcon })]);
};
