import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Progress as KitProgress } from "effect/ui/kit";
import "./progress.css";

/**
 * What a progress bar shows. There is no way to add classes or styles, and
 * the value is always known.
 */
export type ProgressOptions = {
  /** Tells this bar apart from its siblings. Use a stable name, never a list index. */
  readonly key: string;
  /** What is being counted, such as "Chores done". It names the bar. */
  readonly label: string;
  /** How far along. Values outside 0 to `max` are held to that range, and `NaN` counts as 0. */
  readonly value: number;
  /** The full amount, 100 by default. Without a positive, finite amount the bar stays empty. */
  readonly max?: number | undefined;
  /** The value in words, such as "3 of 5", shown and read aloud. A whole percentage by default. */
  readonly valueText?: string | undefined;
  /** Hides the label from sight when nearby text already says it. It still names the bar. */
  readonly labelHidden?: boolean | undefined;
  /** Omits the visible number. The bar still reports the full value to assistive technology. */
  readonly valueHidden?: boolean | undefined;
};

const fullAmount = (max: number) => (Number.isFinite(max) && max > 0 ? max : 0);

const amount = (value: number, max: number) =>
  Number.isNaN(value) ? 0 : Math.min(Math.max(value, 0), max);

const shift = (percentage: number) =>
  percentage > 0 ? `calc(max(${percentage}%, var(--fd-ui-spacing) * 2) - 100%) 0` : "-100% 0";

/**
 * The library's progress bar, built on the kit's `Progress`: a label and the
 * value in words above a bar. Use it for a known share of a whole, such as
 * chores done today or stars saved toward a goal.
 */
export const Progress = <M>(h: Html.H<M>, options: ProgressOptions): View.Element<M> => {
  const { key, label, value, valueText } = options;
  const max = fullAmount(options.max ?? 100);

  return View.build(h.div.key(key).class("box-border w-full min-w-0"), [
    KitProgress(h, {
      key,
      props: { value: amount(value, max), max, valueText },
      view: (progress) =>
        progress
          .root(h.div.class("relative m-0 grid grid-cols-1 gap-1.5 font-sans text-caption"))
          .children(
            h.div
              .class(
                options.labelHidden && options.valueHidden
                  ? "contents"
                  : "flex items-baseline justify-between gap-3",
              )
              .children(
                progress
                  .label(
                    h.span.class(
                      options.labelHidden === true
                        ? "sr-only"
                        : "min-w-0 flex-1 text-ink wrap-break-word",
                    ),
                  )
                  .children(label),
                options.valueHidden !== true &&
                  progress.value(
                    h.span.class(
                      "ms-auto max-w-3/4 shrink-0 text-end text-muted tabular-nums wrap-break-word",
                    ),
                  ),
              ),
            progress
              .track(
                h.div.class(
                  "isolate h-2 overflow-hidden rounded-pill bg-fill rtl:-scale-x-100 forced-colors:outline-1 forced-colors:outline-solid",
                ),
              )
              .children(
                h.div
                  .class(
                    "fd-ui-progress-fill h-full w-full rounded-pill bg-accent ease-out motion-safe:transition-transform motion-safe:duration-250",
                  )
                  .style({ translate: shift(progress.percentage ?? 0) }),
              ),
          ),
    }),
  ]);
};
