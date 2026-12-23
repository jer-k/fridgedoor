import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { RadioGroup } from "effect/ui/kit";

const track =
  "m-0 box-border flex w-fit min-w-0 max-w-full flex-wrap rounded-control border-0 bg-tint px-1 py-0 font-sans text-body font-semibold";

const row = "grid min-w-0 max-w-full flex-auto grid-flow-col auto-cols-fr";

const radio =
  "group relative m-0 box-border flex min-h-target min-w-target appearance-none border-0 bg-transparent px-0 py-1 font-sans text-body font-semibold touch-manipulation select-none tap-transparent outline-0 focus-visible:z-10";

const face =
  "box-border flex min-w-0 flex-1 items-center justify-center rounded-inner px-1 py-1 text-center hyphens-auto wrap-break-word before:w-2.5 after:w-2.5 group-focus-visible:outline-3 group-focus-visible:outline-offset-2 group-focus-visible:outline-focus";

const unchecked =
  "bg-transparent text-muted group-enabled:group-hover:text-ink group-enabled:group-active:bg-fill group-enabled:group-active:text-ink group-enabled:group-active:transition-press group-enabled:group-active:duration-press group-enabled:group-active:ease-out";

/** One view a segmented control can switch to. */
export type SegmentedControlOption<Value extends string> = {
  readonly value: Value;
  /** The visible text, which also names the radio. */
  readonly label: string;
  readonly disabled?: boolean | undefined;
};

/**
 * What a segmented control shows and does. There is no way to add classes or
 * styles: it sizes itself to its labels and its container.
 */
export type SegmentedControlOptions<M, Value extends string> = {
  /** Stable instance key. Give each control under one parent its own. */
  readonly key: string;
  /** The accessible name of the group, such as "Calendar view". */
  readonly label: string;
  /** The selected option. The caller owns it. */
  readonly value: NoInfer<Value>;
  /** Maps a pick to a message. The selection moves only when `value` does. */
  readonly onSelect: (value: NoInfer<Value>) => NoInfer<M> | undefined;
  /** The views, in reading and keyboard order. */
  readonly options: ReadonlyArray<SegmentedControlOption<Value>>;
};

/** Four or more options form two halves, so a narrow track wraps into balanced rows. */
const rowsOf = <Item>(items: ReadonlyArray<Item>): ReadonlyArray<ReadonlyArray<Item>> => {
  if (items.length < 4) return [items];

  const half = Math.ceil(items.length / 2);

  return [items.slice(0, half), items.slice(half)];
};

/**
 * Switches how the same content is viewed, such as Day, Week or Month. It is a
 * radio group built on the kit's `RadioGroup`: one Tab stop, and arrow keys
 * move and select. To switch between sections of a page, use Tabs instead.
 * Keep labels to a word or two, since options share the width equally.
 */
export const SegmentedControl = <M, const Value extends string>(
  h: Html.H<M>,
  options: SegmentedControlOptions<M, Value>,
): View.Child<M> => {
  const items = options.options;

  return RadioGroup(h, {
    key: options.key,
    props: { value: options.value, items },
    onEmit: {
      Picked: ({ value }) => {
        const picked = items.find((item) => item.value === value);

        return picked === undefined ? undefined : options.onSelect(picked.value);
      },
    },
    view: (group) => {
      const draw = (item: SegmentedControlOption<Value>) => {
        const checked = item.value === options.value;

        const classes = [
          radio,
          item.disabled === true ? "cursor-default opacity-50" : "cursor-pointer",
          item === items[0] && "-ms-1 ps-1",
          item === items.at(-1) && "-me-1 pe-1",
        ]
          .filter(Boolean)
          .join(" ");

        return group
          .radio({ element: h.button.class(classes), value: item.value })
          .children(
            h.span
              .class(
                `${face} ${checked ? "bg-accent text-on-accent forced-colors:underline" : unchecked}`,
              )
              .children(h.span.class("max-w-full").children(item.label)),
          );
      };

      return group
        .root(h.div.class(track).attr("aria-label", options.label))
        .children(
          rowsOf(items).map((half, index) =>
            h.div.key(`row-${index}`).class(row).children(half.map(draw)),
          ),
        );
    },
  });
};
