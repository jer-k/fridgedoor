import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Checkbox as KitCheckbox } from "effect/ui/kit";
import { Icon } from "./icon.ts";
import { check } from "./icons/check.ts";
import "./checkbox.css";
import "./check-row.css";

const row =
  "m-0 box-border flex min-w-0 flex-wrap items-center gap-x-2 border-0 border-t border-line font-sans text-body text-ink first:border-t-0 first:pt-0 last:pb-0";

const control =
  "fd-check-row m-0 box-border flex min-h-target min-w-0 grow basis-40 appearance-none items-center gap-3 rounded-control border-0 bg-transparent px-2 py-1.5 font-sans text-body text-ink text-start touch-manipulation select-none tap-transparent outline-0 focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus";

const pressable =
  "cursor-pointer transition-press duration-press ease-out hover:bg-fill active:bg-fill-hover";

const box =
  "fd-checkbox box-border grid size-6 shrink-0 place-items-center rounded-inner border-solid border-control bg-surface text-on-accent data-checked:border-accent data-checked:bg-accent";

const stateTones = {
  muted: "text-muted",
  warning: "text-warning",
};

/** What one row shows and does. There is no way to add classes or styles. */
export type CheckRowOptions<M, R> = {
  /** Identifies the row among its siblings. */
  readonly key: string;
  /** What gets ticked off, such as "Unload the dishwasher". Line breaks show. */
  readonly title: string;
  /** A second line under the title, such as who and when. */
  readonly detail?: string | undefined;
  /**
   * The spoken name, when the title and detail joined by a comma don't say it
   * well. It must start with `title`, so that people can say what they see.
   */
  readonly accessibleLabel?: string | undefined;
  /** A state in words, such as "Saving…" or "Late". It is also read as the description. */
  readonly state?: string | undefined;
  /** Use `warning` for a state someone should act on, such as "Late" or "Missed". */
  readonly stateTone?: keyof typeof stateTones | undefined;
  /** Whether the row is finished. The caller owns it. */
  readonly checked: boolean;
  /** Maps a press to a message. The box moves only when `checked` does. */
  readonly onToggle: (checked: boolean) => NoInfer<M> | undefined;
  /**
   * The row can't be changed right now, as while it saves. It keeps focus and
   * ignores presses.
   */
  readonly locked?: boolean | undefined;
  /**
   * The row can't be picked at all, as when a chore was skipped. It leaves the
   * tab order.
   */
  readonly disabled?: boolean | undefined;
  /**
   * Puts the detail at the end of the title's line when both fit. Use it on a
   * wall display, where height is short.
   */
  readonly detailBeside?: boolean | undefined;
  /** Leaves space above the row, such as before the first finished item of a list. */
  readonly separated?: boolean | undefined;
  /** Buttons beside the row, such as "Move". They are not part of the checkbox. */
  readonly trailing?: View.Content<M, R> | undefined;
  /** Gives the caller a ref to the checkbox, such as to focus it. */
  readonly ref?: Parameters<Html.H<M>["button"]["ref"]>[0] | undefined;
  /**
   * What a press would do now, for a page that uses `GuardCompletionPress`.
   * Written as `data-completion-action` on the checkbox.
   */
  readonly completionAction?: string | undefined;
};

/**
 * A row that is one checkbox: a press anywhere on it ticks it off. Use it for
 * a chore or a shopping item, inside a `List`. When pressing the text should do
 * something else, such as open an editor, use a `ListRow` with a `Checkbox`.
 */
export const CheckRow = <M, R = never>(
  h: Html.H<M>,
  options: CheckRowOptions<M, R>,
): View.Element<M, NoInfer<R>> => {
  const { checked, detail, key, onToggle, ref, state, title, trailing } = options;
  const disabled = options.disabled === true;
  const locked = options.locked === true;
  const still = disabled || locked;
  const label = options.accessibleLabel ?? (detail === undefined ? title : `${title}, ${detail}`);

  const text = h.span.class(
    options.detailBeside === true
      ? "flex min-w-0 grow basis-2/5 flex-wrap items-baseline justify-between gap-x-3"
      : "block min-w-0 grow basis-2/5",
  );

  const toggle = KitCheckbox(h, {
    key,
    props: { checked, disabled, readOnly: locked },
    onEmit: { Toggled: (event) => onToggle(event.checked) },
    view: (parts) => {
      let button = h.button.class(`${control} ${still ? "cursor-default" : pressable}`);

      if (ref !== undefined) button = button.ref(ref);

      return parts
        .root(button)
        .attrs({
          "aria-label": label,
          "aria-description": state,
          "aria-disabled": locked ? "true" : undefined,
          "data-completion-action": options.completionAction,
        })
        .children(
          parts
            .indicator(h.span.class(`${box} ${still ? "opacity-50" : ""}`))
            .children(
              h.span.class("fd-checkbox-mark flex").children(Icon(h, { icon: check, size: 1 })),
            ),
          h.span.class("flex min-w-0 flex-1 flex-wrap items-center gap-x-3").children(
            text.children(
              h.span
                .class(
                  `block min-w-0 whitespace-pre-wrap font-semibold wrap-anywhere ${checked ? "text-muted line-through" : "text-ink"}`,
                )
                .attr("dir", "auto")
                .children(title),
              detail !== undefined &&
                h.span
                  .class("block min-w-0 text-caption text-muted tabular-nums wrap-anywhere")
                  .attr("dir", "auto")
                  .children(detail),
            ),
            state !== undefined &&
              h.span
                .class(
                  `ms-auto min-w-0 text-caption font-semibold wrap-anywhere ${stateTones[options.stateTone ?? "muted"]}`,
                )
                .children(state),
          ),
        );
    },
  });

  const space = trailing === undefined ? "py-0.5" : "py-1";
  const gap = options.separated === true ? " mt-3 first:mt-0" : "";

  return View.build(h.li.key(key).class(`${row} ${space}${gap}`), [
    toggle,
    trailing !== undefined &&
      h.div.class("ms-auto flex max-w-full shrink-0 items-center gap-2").children(trailing),
  ]);
};
