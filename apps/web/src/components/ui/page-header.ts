import { View } from "effect/ui";
import type { Html } from "effect/ui/html";

/** An action beside the page's name, such as a `Button`. A false entry is left out. */
export type PageHeaderAction<M, R = never> = View.Element<M, R> | false | null | undefined;

/**
 * What the top of a page says and offers. There is no way to add classes or
 * styles, and the page decides the space around the header.
 */
export type PageHeaderOptions<Actions> = {
  /** The page's name, drawn as its only `h1`. */
  readonly title: string;
  /** A short plain line under the name, such as a date range. */
  readonly subtitle?: string | undefined;
  /** The page's main actions, in reading order. */
  readonly actions?: Actions | undefined;
  /** Set it when the page moves focus to its heading, as after navigation. */
  readonly id?: string | undefined;
};

/**
 * The top of every page: its name, an optional line under it and its main
 * actions. Use it once per page, since it draws the page's `h1`. The actions
 * move below the name when both don't fit on one line.
 */
export const PageHeader = <M, const Actions extends ReadonlyArray<PageHeaderAction<M, any>> = []>(
  h: Html.H<M>,
  options: PageHeaderOptions<Actions>,
): View.Element<M, View.Requirements<Actions>> => {
  const { actions, id, subtitle, title } = options;

  let heading = h.h1.class(
    "m-0 rounded-control font-serif text-title font-heading text-ink wrap-anywhere focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
  );

  if (id !== undefined) heading = heading.id(id).attr("tabindex", "-1");

  return View.build(
    h.header.class(
      "m-0 box-border flex w-full min-w-0 flex-wrap items-center justify-between gap-3",
    ),
    [
      h.div
        .class("flex min-w-0 max-w-full flex-col gap-1")
        .children(
          heading.children(title),
          subtitle !== undefined &&
            h.p
              .class("m-0 font-sans text-caption font-normal tabular-nums text-muted wrap-anywhere")
              .children(subtitle),
        ),
      actions?.some(Boolean) === true &&
        h.div.class("flex min-w-0 max-w-full flex-wrap items-center gap-2").children(actions),
    ],
  );
};
