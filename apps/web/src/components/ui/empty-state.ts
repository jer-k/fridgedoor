import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Icon, type IconGlyph } from "./icon.ts";

/** What an empty card, section or page says, and the one thing to do about it. */
export type EmptyStateOptions<M, R> = {
  /** A short line saying what is missing, such as "No chores tonight". */
  readonly title: string;
  /** Says what will show up here, or how to get it to. */
  readonly message?: string | undefined;
  /** Decorative: the title must make sense without it. */
  readonly icon?: IconGlyph | undefined;
  /** One control, such as a `Button` that adds the first item. */
  readonly action?: View.Element<M, R> | undefined;
};

const text = "m-0 max-w-68 text-center text-body text-balance wrap-anywhere";

/**
 * Use it where a card, section or page has nothing to list yet. It centers
 * itself across its parent, draws no surface and pads only above and below,
 * so put it inside whatever holds the list.
 *
 * The title is not a heading, and there is no live region: a list that empties
 * because of something the person just did needs no second announcement.
 */
export const EmptyState = <M, R = never>(
  h: Html.H<M>,
  options: EmptyStateOptions<M, R>,
): View.Element<M, R> => {
  const { action, icon, message, title } = options;

  return View.build(
    h.div.class(
      "m-0 box-border flex w-full min-w-0 flex-col items-center border-0 bg-transparent px-0 py-6 font-sans",
    ),
    [
      icon !== undefined &&
        h.span.class("mb-2 flex text-heading text-muted").children(Icon(h, { icon, size: 1.5 })),
      h.p.class(`${text} font-semibold text-ink`).children(title),
      message !== undefined && h.p.class(`${text} mt-1 font-normal text-muted`).children(message),
      action !== undefined &&
        h.div.class("mt-4 flex min-w-0 max-w-full justify-center").children(action),
    ],
  );
};
