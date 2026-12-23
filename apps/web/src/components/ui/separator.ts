import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Separator as KitSeparator } from "effect/ui/kit";

/**
 * Which way a separator runs, and the optional words in the middle of a
 * horizontal one. A vertical separator takes no `label`.
 */
export type SeparatorOptions =
  | {
      readonly orientation?: "horizontal" | undefined;
      /** A short word or phrase between two lines, such as "or". */
      readonly label?: string | undefined;
    }
  | {
      readonly orientation: "vertical";
      readonly label?: never;
    };

const rules = {
  horizontal: "box-border m-0 h-0 w-full min-w-4 border-0 border-t border-solid border-line",
  vertical:
    "box-border m-0 w-0 min-h-lh self-stretch border-0 border-s border-solid border-line text-body",
};

const side = "box-border h-0 min-w-4 flex-1 border-0 border-t border-solid border-line";

/**
 * An ordinary word never splits. A label with a very long unbroken one may
 * break anywhere, so it can't widen a grid or flex track.
 */
const wrapping = (label: string) => (/\S{20}/u.test(label) ? "wrap-anywhere" : "wrap-break-word");

/**
 * A thin line between two groups that belong together but differ, such as a
 * form's settings and its delete action. Rows of a list have their own
 * dividers. It has no margin, so the parent spaces it.
 *
 * Without a `label` it is a separator to screen readers. With one it is plain
 * text between two lines, since a separator role would hide the words.
 */
export const Separator = <M>(h: Html.H<M>, options: SeparatorOptions = {}): View.Element<M> => {
  const { label, orientation = "horizontal" } = options;

  if (label === undefined) {
    return View.build(KitSeparator(h, { props: { orientation } }).class(rules[orientation]), []);
  }

  return View.build(h.div.class("m-0 flex w-full min-w-0 items-center gap-3"), [
    h.span.class(side),
    h.span
      .class(
        "min-w-label text-center font-sans text-caption font-normal text-muted " + wrapping(label),
      )
      .children(label),
    h.span.class(side),
  ]);
};
