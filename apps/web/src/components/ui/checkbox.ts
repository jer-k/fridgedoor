import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Checkbox as KitCheckbox, CheckboxGroup as KitCheckboxGroup } from "effect/ui/kit";
import type { FieldControl, FieldGroupControl } from "./field.ts";
import { Icon } from "./icon.ts";
import { check } from "./icons/check.ts";

const checkboxSquare =
  "fd-checkbox box-border grid size-6 shrink-0 place-items-center rounded-inner border-checkbox border-solid bg-surface text-on-accent data-checked:bg-accent transition-checkbox duration-press ease-out";

const checkboxMark =
  "fd-checkbox-mark flex opacity-0 transition-checkmark duration-press ease-out *:size-4 motion-safe:scale-70 group-data-checked/checkbox:opacity-100 motion-safe:group-data-checked/checkbox:scale-100 group-focus-visible/checkbox:duration-0";

const box =
  "group/checkbox relative m-0 appearance-none p-0 font-sans text-body touch-manipulation select-none tap-transparent outline-0 focus-visible:duration-0 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus after:absolute after:top-1/2 after:left-1/2 after:size-target after:-translate-1/2";

const boxClass = (disabled: boolean, invalid: boolean) =>
  [
    checkboxSquare,
    box,
    invalid ? "border-danger" : "border-control data-checked:border-accent",
    disabled ? "cursor-default opacity-50" : "cursor-pointer",
  ].join(" ");

const tick = <M>(h: Html.H<M>) => Icon(h, { icon: check, size: 1 });

/** Check Row owns the button, so its square is the kit indicator. */
export const CheckboxRowIndicator = <M>(
  h: Html.H<M>,
  indicator: View.Part<"span", []>,
  disabled: boolean,
) =>
  indicator(
    h.span
      .class(
        `${checkboxSquare} border-control data-checked:border-accent group-focus-visible/checkbox:duration-0`,
      )
      .class(disabled && "opacity-50"),
  ).children(h.span.class(checkboxMark).children(tick(h)));

export type CheckboxOptions<M> = {
  readonly checked: boolean;
  readonly onToggle: (checked: boolean) => NoInfer<M>;
  /**
   * Tells checkboxes under one parent apart. It defaults to the `id` or
   * `label`, so set it when two rows share a label.
   */
  readonly key?: string | undefined;
} & (
  | {
      readonly field: FieldControl;
      readonly label?: never;
      readonly disabled?: never;
      readonly id?: never;
    }
  | {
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
      const bare = h.button.class(boxClass(disabled, field?.invalid === true));
      const root = field === undefined ? bare.attr("aria-label", label) : field.part(bare);

      return parts
        .root(root)
        .children(parts.indicator(h.span.class(checkboxMark)).children(tick(h)));
    },
  });
};

const choice = "m-0 box-border flex min-w-0 items-start gap-3 font-sans text-body font-semibold";

export type CheckboxGroupOption = {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean | undefined;
};

export type CheckboxGroupOptions<M> = {
  readonly field: FieldGroupControl;
  /** Stacks choices by default. Inline choices wrap onto new lines as needed. */
  readonly layout?: "stacked" | "inline" | undefined;
  readonly value: ReadonlyArray<string>;
  readonly options: ReadonlyArray<CheckboxGroupOption>;
  /** Maps a press to a message carrying the ticked values, in the order of `options`. */
  readonly onChange: (value: ReadonlyArray<string>) => NoInfer<M>;
};

export const CheckboxGroup = <M>(h: Html.H<M>, options: CheckboxGroupOptions<M>): View.Node<M> => {
  const { field, onChange, value } = options;
  const items = options.options;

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
            h.div.class(
              options.layout === "inline"
                ? "flex min-w-0 flex-wrap gap-x-5"
                : "grid min-w-0 grid-cols-1",
            ),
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
                        .root(field.part(h.button.class(boxClass(disabled, field.invalid))))
                        .children(parts.indicator(h.span.class(checkboxMark)).children(tick(h))),
                  }),
                ),
                h.span
                  .class("min-w-0 py-target-label wrap-anywhere")
                  .attr("dir", "auto")
                  .children(item.label),
              );
          }),
        ),
  });
};
