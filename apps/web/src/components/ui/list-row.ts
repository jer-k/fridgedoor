import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button as KitButton } from "effect/ui/kit";
import "./list-row.css";

const list = "m-0 box-border min-w-0 list-none p-0";

const row =
  "group relative isolate m-0 box-border flex min-h-target min-w-0 items-center gap-3 border-0 border-t border-line py-3 font-sans text-body text-ink first:border-t-0 first:pt-0 last:pb-0";

const titleText = "m-0 block font-sans text-body font-semibold text-ink wrap-anywhere";

const pressable = [
  "box-border w-full cursor-pointer appearance-none border-0 bg-transparent p-0 text-start touch-manipulation select-none tap-transparent focus-visible:outline-hidden",
  "before:absolute before:-inset-x-2 before:inset-y-0 before:-z-10 before:rounded-control before:transition-press before:duration-press before:ease-out hover:before:bg-fill active:before:bg-fill-hover",
  "after:absolute after:-inset-x-2 after:inset-y-0 after:rounded-control focus-visible:after:outline-3 focus-visible:after:outline-offset-2 focus-visible:after:outline-focus",
  "group-first:before:-top-2 group-first:after:-top-2 group-last:before:-bottom-2 group-last:after:-bottom-2",
].join(" ");

/** What a list holds and how assistive technology names it. */
export type ListOptions<C> = {
  /** An accessible name, such as "Tonight's chores". */
  readonly label?: string | undefined;
  /** The rows. Any children type-check, so pass only `ListRow` results. */
  readonly children: C;
};

/**
 * Holds `ListRow`s that belong together, with a divider between each pair.
 * It draws no card of its own, so put it in one. Its children must be
 * `ListRow`s: the types cannot tell them from other elements.
 */
export const List = <M, const C extends View.Children<M>>(
  h: Html.H<M>,
  options: ListOptions<C>,
): View.Element<M, View.Requirements<C[number]>> => {
  let element = h.ul.class(list).attr("role", "list");

  if (options.label !== undefined) element = element.attr("aria-label", options.label);

  return View.build(element, options.children);
};

/** What one row shows, and what pressing it does. */
export type ListRowOptions<M, L, T> = {
  /** Identifies the row among its siblings. */
  readonly key: string;
  readonly title: string;
  /** A second line under the title, such as who and when. */
  readonly detail?: string | undefined;
  /** A checkbox, avatar or icon before the text. */
  readonly leading?: View.Content<M, L> | undefined;
  /** A badge or one button after the text. It moves under the text when too wide. */
  readonly trailing?: View.Content<M, T> | undefined;
  /**
   * Makes the title a button whose press area is the whole row. Controls in
   * `leading` and `trailing` still work on their own.
   */
  readonly onPress?: NoInfer<M> | undefined;
  /** The title button's `id`. Pass it as a dialog's `triggerId` so focus returns to this row. */
  readonly id?: string | undefined;
};

/**
 * One thing in a list, such as a chore, a dinner or a setting. Draw it
 * inside a `List`.
 */
export const ListRow = <M, L = never, T = never>(
  h: Html.H<M>,
  options: ListRowOptions<M, L, T>,
): View.Element<M, NoInfer<L | T>> => {
  const { detail, id, key, leading, onPress, title, trailing } = options;

  const heading =
    onPress === undefined
      ? h.span.class(titleText).attr("dir", "auto").children(title)
      : KitButton(h, {
          element: h.button.class(`${titleText} ${pressable}`),
          onPress,
        })
          .attrs({ id, dir: "auto", "aria-description": detail })
          .children(title);

  return View.build(h.li.key(key).class(row), [
    leading !== undefined &&
      h.div.class("flex shrink-0 items-center").attr("data-list-row-slot", "").children(leading),
    h.div
      .class("flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2")
      .children(
        h.div
          .class("min-w-0 grow basis-2/5")
          .children(
            heading,
            detail !== undefined &&
              h.span
                .class("block text-caption text-muted tabular-nums wrap-anywhere")
                .attr("dir", "auto")
                .children(detail),
          ),
        trailing !== undefined &&
          h.div
            .class("flex max-w-full shrink-0 items-center")
            .attr("data-list-row-slot", "")
            .children(trailing),
      ),
  ]);
};
