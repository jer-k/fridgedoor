import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Checkbox, CheckboxGroup, RadioGroup } from "effect/ui/kit";
import { Avatar, type AvatarOptions } from "./avatar.ts";
import type { FieldGroupControl } from "./field.ts";
import { Icon, type IconGlyph } from "./icon.ts";

const group =
  "group/chips m-0 box-border flex min-w-0 max-w-full flex-wrap items-start gap-x-related gap-y-chip-row-gap p-0 font-sans";

const chip =
  "group/chip relative m-0 box-border flex min-h-chip-face min-w-target max-w-full appearance-none items-center justify-center gap-icon rounded-pill border font-sans text-chip font-semibold touch-manipulation select-none tap-transparent transition-chip duration-press ease-out group-has-focus-visible/chips:duration-0 after:content-chip-hit after:absolute after:-inset-x-px after:inset-y-chip-hit-inset focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

const dotClasses =
  "fd-ui-chip-dot size-chip-dot shrink-0 rounded-pill bg-chip-dot outline-1 -outline-offset-1 outline-current/55 forced-color-adjust-none group-aria-checked/chip:shadow-chip-dot";

const avatarContents =
  "contents *:first:size-chip-avatar *:first:*:text-chip-initials forced-colors:*:first:forced-color-adjust-auto";

const pressable = "cursor-pointer motion-safe:active:scale-97";

export type ChipOption<Value extends string> = {
  readonly value: Value;
  readonly label: string;
  /** Names the chip where `label` is too short to say it, such as "Mon" or an emoji. */
  readonly accessibleLabel?: string | undefined;
  readonly disabled?: boolean | undefined;
} & (
  | {
      readonly avatar?: Pick<AvatarOptions, "name" | "color"> | undefined;
      readonly icon?: never;
      readonly dot?: never;
    }
  | {
      readonly icon?: IconGlyph | undefined;
      readonly avatar?: never;
      readonly dot?: never;
    }
  | {
      /**
       * The CSS color of the person this chip stands for, drawn as a small
       * round dot before the label as decoration. Use it where the label is
       * the person's name and initials would only repeat it.
       */
      readonly dot?: string | undefined;
      readonly avatar?: never;
      readonly icon?: never;
    }
);

export type ChipsName =
  | {
      readonly field: FieldGroupControl;
      readonly label?: never;
      readonly key?: never;
    }
  | {
      readonly label: string;
      /** Stable instance key. Give each set under one parent its own. */
      readonly key: string;
      readonly field?: never;
    };

export type ChipsOptions<M, Value extends string> = ChipsName & {
  readonly value: NoInfer<Value> | null;
  readonly options: ReadonlyArray<ChipOption<Value>>;
  readonly onSelect: (value: NoInfer<Value>) => NoInfer<M> | undefined;
};

export type MultiChipsOptions<M, Value extends string> = ChipsName & {
  readonly values: ReadonlyArray<NoInfer<Value>>;
  readonly options: ReadonlyArray<ChipOption<Value>>;
  /** Gets the whole new list, in the order of `options`. */
  readonly onChange: (values: ReadonlyArray<NoInfer<Value>>) => NoInfer<M> | undefined;
};

const wrapping = (label: string) => (/\S{20}/u.test(label) ? "wrap-anywhere" : "wrap-break-word");

type ChipState = {
  readonly picked: boolean;
  readonly disabled: boolean;
  readonly invalid: boolean;
};

const look = ({ picked, disabled, invalid }: ChipState) => {
  if (disabled) {
    return picked
      ? "text-muted border-control bg-fill-hover forced-colors:forced-color-adjust-none forced-colors:border-system-gray-text forced-colors:bg-system-gray-text forced-colors:text-system-canvas"
      : "text-muted border-line bg-surface forced-colors:border-system-gray-text";
  }

  if (picked) {
    const outline = invalid
      ? "border-danger"
      : "border-accent not-forced-colors:hover:border-accent-hover";

    return `${outline} bg-accent text-on-accent not-forced-colors:hover:bg-accent-hover forced-colors:forced-color-adjust-none forced-colors:border-system-highlight forced-colors:bg-system-highlight forced-colors:text-system-highlight-text`;
  }

  const outline = invalid ? "border-danger" : "border-control";

  return `${outline} bg-surface text-ink hover:bg-fill active:bg-fill-hover`;
};

const chipClasses = <Value extends string>(option: ChipOption<Value>, state: ChipState) =>
  [
    chip,
    option.avatar === undefined
      ? "px-3.25 py-chip-pad"
      : "py-chip-avatar-pad ps-chip-avatar-pad pe-3.25",
    state.disabled ? "cursor-default" : pressable,
    look(state),
  ].join(" ");

const contents = <M, Value extends string>(
  h: Html.H<M>,
  option: ChipOption<Value>,
): View.Element<M> => {
  const { avatar, dot, icon, label } = option;
  const centered = avatar === undefined && icon === undefined && dot === undefined;

  return View.build(h.span.class(avatar === undefined ? "contents" : avatarContents), [
    avatar !== undefined &&
      Avatar(h, { name: avatar.name, color: avatar.color, size: "small", decorative: true }),
    icon !== undefined && Icon(h, { icon, size: "control" }),
    dot !== undefined &&
      h.span.class(dotClasses).attr("aria-hidden", "true").style({ "--fd-ui-chip-dot": dot }),
    h.span
      .class(`min-w-0 ${centered ? "text-center" : "text-start"} ${wrapping(label)}`)
      .attr("dir", "auto")
      .children(label),
  ]);
};

/**
 * A wrapping row of short pills that picks exactly one, such as a part of the
 * day or whose chores a list shows. It is a radio group built on the kit's
 * `RadioGroup`: one Tab stop, and arrow keys move and pick. To switch how the
 * same content is viewed, use `SegmentedControl`. For choices that need
 * explaining, use radio cards, and for something that can't be pressed, use
 * `Badge`.
 */
export const Chips = <M, const Value extends string>(
  h: Html.H<M>,
  options: ChipsOptions<M, Value>,
): View.Child<M> => {
  const { field } = options;
  const items = options.options;
  const allDisabled = field?.disabled === true;

  return RadioGroup(h, {
    key: options.key ?? "chips",
    props: {
      value: options.value,
      items: items.map((item) => ({ value: item.value, disabled: item.disabled })),
      disabled: allDisabled,
      invalid: field?.invalid,
    },
    onEmit: {
      Picked: ({ value }) => {
        const picked = items.find((item) => item.value === value);

        return picked === undefined ? undefined : options.onSelect(picked.value);
      },
    },
    view: (radios) => {
      const root = h.div.class(group);

      return radios
        .root(field === undefined ? root.attr("aria-label", options.label) : field.group(root))
        .children(
          items.map((item) => {
            const disabled = allDisabled || item.disabled === true;
            const picked = item.value === options.value;

            let button = h.button.class(
              chipClasses(item, { picked, disabled, invalid: field?.invalid === true }),
            );

            if (item.accessibleLabel !== undefined) {
              button = button.attr("aria-label", item.accessibleLabel);
            }

            return radios
              .radio({
                element: field === undefined ? button : field.part(button),
                value: item.value,
              })
              .children(contents(h, item));
          }),
        );
    },
  });
};

/**
 * A wrapping row of short pills that picks any number, including none, such as
 * the weekdays a chore repeats on or who it is for. Each chip is a checkbox
 * with its own Tab stop, built on the kit's `CheckboxGroup`. For longer
 * labels, use a checkbox group, and for something that can't be pressed, use
 * `Badge`.
 */
export const MultiChips = <M, const Value extends string>(
  h: Html.H<M>,
  options: MultiChipsOptions<M, Value>,
): View.Child<M> => {
  const { field } = options;
  const items = options.options;
  const allDisabled = field?.disabled === true;

  return CheckboxGroup(h, {
    key: options.key ?? "chips",
    props: { value: options.values, disabled: allDisabled },
    onEmit: {
      Updated: ({ value }) =>
        options.onChange(items.map((item) => item.value).filter((item) => value.includes(item))),
    },
    view: (boxes) => {
      const root = h.div.class(group);

      return boxes
        .root(field === undefined ? root.attr("aria-label", options.label) : field.group(root))
        .children(
          items.map((item) =>
            Checkbox(h, {
              key: item.value,
              props: { value: item.value, disabled: allDisabled || item.disabled === true },
              view: (box) => {
                let button = h.button.class(
                  chipClasses(item, {
                    picked: box.checked,
                    disabled: box.disabled,
                    invalid: field?.invalid === true,
                  }),
                );

                if (item.accessibleLabel !== undefined) {
                  button = button.attr("aria-label", item.accessibleLabel);
                }

                return box
                  .root(field === undefined ? button : field.part(button))
                  .children(contents(h, item));
              },
            }),
          ),
        );
    },
  });
};
