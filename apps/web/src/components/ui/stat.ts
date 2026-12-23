import { View } from "effect/ui";
import type { Html } from "effect/ui/html";

/** What a stat shows. Every string is text the caller has already formatted. */
export type StatOptions = {
  /** The number worth reading, such as "12", "$12.50", "3 of 5" or "72°". */
  readonly value: string;
  /** What the value counts, such as "Stars". */
  readonly label: string;
  /** A short line under the value, such as "8 to go for movie night". */
  readonly detail?: string | undefined;
};

/** An ordinary word never splits. A very long unbroken one may, so it can't widen its column. */
const wrapping = (text: string) => (/\S{20}/u.test(text) ? "wrap-anywhere" : "wrap-break-word");

/**
 * An ordinary amount such as "$12.50" never splits, since half a number reads
 * as another number. A longer one may, because it is drawn large.
 */
const valueWrapping = (value: string) =>
  /\S{11}/u.test(value) ? "wrap-anywhere" : "wrap-break-word";

const note = "m-0 p-0 text-caption font-normal text-muted tabular-nums";

/**
 * One number to read from across the room, with what it counts. Use it for a
 * balance, a count or a countdown. It draws no surface, so put it in a card
 * when it needs one, and wrap it in a live region when changes should be
 * announced.
 */
export const Stat = <M>(h: Html.H<M>, options: StatOptions): View.Element<M> => {
  const { detail, label, value } = options;

  return View.build(
    h.dl.class("m-0 box-border flex min-w-0 flex-col gap-1 p-0 text-start font-sans"),
    [
      h.dt
        .class(`${note} ${wrapping(label)}`)
        .attr("dir", "auto")
        .children(label),
      h.dd
        .class(`m-0 p-0 text-title font-semibold text-ink tabular-nums ${valueWrapping(value)}`)
        .children(value),
      detail !== undefined &&
        h.dd
          .class(`${note} ${wrapping(detail)}`)
          .attr("dir", "auto")
          .children(detail),
    ],
  );
};
