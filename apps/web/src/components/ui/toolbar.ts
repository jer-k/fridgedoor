import { View } from "effect/ui";
import type { Html } from "effect/ui/html";

const group = "box-border flex min-w-0 max-w-full flex-wrap items-center gap-2";

/** A group of a toolbar's controls, in reading order. A false, null or undefined entry is left out. */
export type ToolbarEntries<M> = ReadonlyArray<View.Content<M, any> | false | null | undefined>;

/**
 * What a toolbar holds. There is no way to add classes or styles: the page
 * decides the space around it.
 */
export type ToolbarOptions<M, Start extends ToolbarEntries<M>, End extends ToolbarEntries<M>> = {
  /** Names the group of controls, such as "Calendar view". */
  readonly label: string;
  /** The controls at the start. */
  readonly start: Start;
  /** The controls at the end, which move to their own line when both groups don't fit. */
  readonly end?: End | undefined;
};

/**
 * The row of controls above the content they change, such as Previous, Today
 * and Next beside a view switch. Every control keeps its own tab stop, so it
 * is a labelled group and not a `role="toolbar"`. Give a control a `key` when
 * a conditional entry comes before it, so it keeps focus when that entry
 * appears or goes.
 */
export const Toolbar = <
  M,
  const Start extends ToolbarEntries<M>,
  const End extends ToolbarEntries<M> = [],
>(
  h: Html.H<M>,
  options: ToolbarOptions<M, Start, End>,
): View.Element<M, View.Requirements<Start[number] | End[number]>> => {
  const start = options.start.filter(Boolean);
  const end = (options.end ?? []).filter(Boolean);

  const root = h.div
    .class("m-0 box-border flex w-full min-w-0 flex-wrap items-center gap-3")
    .class(start.length === 0 ? "justify-end" : "justify-between")
    .attrs({ role: "group", "aria-label": options.label });

  return View.build(root, [
    start.length > 0 && h.div.key("start").class(group).children(start),
    end.length > 0 && h.div.key("end").class(group).children(end),
  ]);
};
