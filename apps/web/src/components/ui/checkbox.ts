import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Checkbox as KitCheckbox, CheckboxGroup as KitCheckboxGroup } from "effect/ui/kit";
import type { FieldControl, FieldGroupControl } from "./field.ts";
import { Icon } from "./icon.ts";
import { check } from "./icons/check.ts";
import "./checkbox.css";

const box =
  "fd-checkbox group relative m-0 box-border grid size-6 shrink-0 appearance-none place-items-center rounded-inner border-0 bg-transparent p-0 font-sans text-body text-on-accent touch-manipulation select-none tap-transparent outline-0 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus after:absolute after:top-1/2 after:left-1/2 after:size-target after:-translate-1/2";

const boxClass = (disabled: boolean) =>
  `${box} ${disabled ? "cursor-default opacity-50" : "cursor-pointer"}`;

const face =
  "fd-checkbox-face pointer-events-none absolute inset-0 box-border rounded-inner border-solid bg-surface group-data-checked:bg-accent";

/** Draws the box. It is a child because the button's own colors can't fade with its motion. */
const boxFace = <M>(h: Html.H<M>, invalid: boolean) =>
  h.span
    .class(face)
    .class(invalid ? "border-danger" : "border-control group-data-checked:border-accent")
    .attr("aria-hidden", "true");

const markClass = "fd-checkbox-mark relative flex";

const tick = <M>(h: Html.H<M>) => Icon(h, { icon: check, size: 1 });

/** What a checkbox shows and does. There is no way to add classes or styles. */
export type CheckboxOptions<M> = {
  /** Whether the box is ticked. The caller owns it. */
  readonly checked: boolean;
  /** Maps a press to a message. The box moves only when `checked` does. */
  readonly onToggle: (checked: boolean) => NoInfer<M>;
  /**
   * Tells checkboxes under one parent apart. It defaults to the `id` or
   * `label`, so set it when two rows share a label.
   */
  readonly key?: string | undefined;
} & (
  | {
      /** From a `Field`, which names, describes and disables the box. */
      readonly field: FieldControl;
      readonly label?: never;
      readonly disabled?: never;
      readonly id?: never;
    }
  | {
      /** The accessible name of a box on its own, such as "Done: Set the table". */
      readonly label: string;
      readonly disabled?: boolean | undefined;
      readonly id?: string | undefined;
      readonly field?: never;
    }
);

/**
 * A box to tick. Use it in a `Field` with `kind: "checkbox"` for a setting
 * that is saved later, or on its own as a `ListRow`'s `leading` control to
 * tick off a chore or grocery item. For several choices, use `CheckboxGroup`.
 */
export const Checkbox = <M>(h: Html.H<M>, options: CheckboxOptions<M>): View.Node<M> => {
  const { checked, field, id, label, onToggle } = options;
  const disabled = field?.disabled ?? options.disabled === true;

  return KitCheckbox(h, {
    key: options.key ?? id ?? label ?? "checkbox",
    props: { checked, disabled, id },
    onEmit: { Toggled: (event) => onToggle(event.checked) },
    view: (parts) => {
      const bare = h.button.class(boxClass(disabled));
      const root = field === undefined ? bare.attr("aria-label", label) : field.part(bare);

      return parts
        .root(root)
        .children(
          boxFace(h, field?.invalid === true),
          parts.indicator(h.span.class(markClass)).children(tick(h)),
        );
    },
  });
};

/** Labels this short sit side by side and wrap. Longer ones stack. */
const shortLabel = 12;

const choice = "m-0 box-border flex min-w-0 items-start gap-3 font-sans text-body font-semibold";

/** One choice in a checkbox group. */
export type CheckboxGroupOption = {
  readonly value: string;
  /** The visible text, which also names the box. */
  readonly label: string;
  readonly disabled?: boolean | undefined;
};

/** What a checkbox group shows and does. There is no way to add classes or styles. */
export type CheckboxGroupOptions<M> = {
  /** From a `Field` with `kind: "group"`, which names the set. */
  readonly field: FieldGroupControl;
  /** The ticked values. The caller owns them. */
  readonly value: ReadonlyArray<string>;
  /** The choices, in reading and keyboard order. */
  readonly options: ReadonlyArray<CheckboxGroupOption>;
  /** Maps a press to a message carrying the ticked values, in the order of `options`. */
  readonly onChange: (value: ReadonlyArray<string>) => NoInfer<M>;
};

/**
 * A set of choices to tick, such as the days a chore repeats. Put it in a
 * `Field` with `kind: "group"`. Short labels wrap in a row, and longer ones
 * stack in a column.
 */
export const CheckboxGroup = <M>(h: Html.H<M>, options: CheckboxGroupOptions<M>): View.Node<M> => {
  const { field, onChange, value } = options;
  const items = options.options;
  const inline = items.every((item) => item.label.length <= shortLabel);

  return KitCheckboxGroup(h, {
    props: { value, disabled: field.disabled },
    onEmit: {
      Updated: (event) =>
        onChange(
          items.filter((item) => event.value.includes(item.value)).map((item) => item.value),
        ),
    },
    view: (group) =>
      group
        .root(
          field.group(
            h.div.class(inline ? "flex min-w-0 flex-wrap gap-x-5" : "grid min-w-0 grid-cols-1"),
          ),
        )
        .children(
          items.map((item) => {
            const disabled = field.disabled || item.disabled === true;

            return h.label
              .key(item.value)
              .class(
                `${choice} ${disabled ? "cursor-default text-muted" : "cursor-pointer text-ink touch-manipulation select-none tap-transparent"}`,
              )
              .children(
                h.span.class("flex h-target shrink-0 items-center").children(
                  KitCheckbox(h, {
                    key: item.value,
                    props: { value: item.value, disabled },
                    view: (parts) =>
                      parts
                        .root(field.part(h.button.class(boxClass(disabled))))
                        .children(
                          boxFace(h, field.invalid),
                          parts.indicator(h.span.class(markClass)).children(tick(h)),
                        ),
                  }),
                ),
                h.span
                  .class("fd-checkbox-choice-label min-w-0 wrap-anywhere")
                  .attr("dir", "auto")
                  .children(item.label),
              );
          }),
        ),
  });
};
