import { Schema } from "effect";
import type { View } from "effect/ui";
import { Html } from "effect/ui/html";
import { RadioGroup } from "effect/ui/kit";
import type { FieldGroupControl } from "./field.ts";
import { Icon, type IconGlyph } from "./icon.ts";
import "./radio-cards.css";

const card =
  "fd-radio-card m-0 box-border flex min-h-target min-w-0 appearance-none items-start gap-3 rounded-control border-solid bg-surface p-3 text-start font-sans text-body touch-manipulation select-none tap-transparent outline-0 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

const mark =
  "fd-radio-card-mark box-border grid size-6 place-items-center rounded-full border-solid";

const dot = "fd-radio-card-dot box-border block size-0 rounded-full border-solid border-on-accent";

const slot = "flex h-lh shrink-0 items-center";

const words = "block min-w-0 wrap-anywhere";

/** Gives each set of cards its own element ids. */
const RadioCardsIds = Html.component({
  name: "RadioCardsIds",
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => ({ id: (name: string, value: string) => p.id(name, value) }),
});

/** One choice on a radio card. */
export type RadioCardsOption<Value extends string> = {
  readonly value: Value;
  /** The visible text, which also names the radio. */
  readonly label: string;
  /** A line that explains the choice. It describes the radio. */
  readonly detail?: string | undefined;
  readonly icon?: IconGlyph | undefined;
  readonly disabled?: boolean | undefined;
};

/**
 * What a set of radio cards shows and does. There is no way to add classes or
 * styles: the cards share a row when their container fits every label, and
 * stack otherwise.
 */
export type RadioCardsOptions<M, Value extends string> = {
  /** The control of a `Field` with `kind: "group"`, which names the set. */
  readonly field: FieldGroupControl;
  /** The picked option, or `null` when nobody has picked yet. The caller owns it. */
  readonly value: NoInfer<Value> | null;
  /** The choices, in reading and keyboard order. */
  readonly options: ReadonlyArray<RadioCardsOption<Value>>;
  /** Maps a pick to a message. The pick moves only when `value` does. */
  readonly onSelect: (value: NoInfer<Value>) => NoInfer<M> | undefined;
};

const wide =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}]/u;

const length = (text: string) =>
  Array.from(text).reduce((total, character) => total + (wide.test(character) ? 2 : 1), 0);

/**
 * The narrowest container that holds every card in one row. It estimates the
 * text in `em`, so it follows density: a label stays on one line, and a
 * detail may wrap but keeps a readable measure.
 */
const rowWidth = (options: ReadonlyArray<RadioCardsOption<string>>): string => {
  const text = Math.max(
    ...options.map((option) =>
      Math.max(length(option.label) * 0.56, Math.min(length(option.detail ?? "") * 0.45, 9)),
    ),
  );

  const icons = options.some((option) => option.icon !== undefined);
  const spaces = icons ? 18 : 15;
  const ems = text + (icons ? 1.2 : 0);
  const gaps = (options.length - 1) * 2;

  return `calc(${options.length} * (var(--fd-ui-spacing) * ${spaces} + 3px + ${ems.toFixed(2)}em) + var(--fd-ui-spacing) * ${gaps})`;
};

/**
 * A small set of choices, shown all at once, where one is always picked and
 * each may need a line of explanation, such as who completes a chore. To
 * switch how the same content is viewed, use `SegmentedControl`. For short
 * words that you can pick several of, use chips. For more than about six
 * choices, use a select. It is a radio group built on the kit's `RadioGroup`:
 * one Tab stop, and arrow keys move and pick. Draw it inside a `Field` with
 * `kind: "group"`, which gives it its name, hint and error.
 */
export const RadioCards = <M, const Value extends string>(
  h: Html.H<M>,
  options: RadioCardsOptions<M, Value>,
): View.Child<M> => {
  const { field, value } = options;
  const items = options.options;
  const invalid = field.invalid && !field.disabled;

  return RadioCardsIds(h, {
    view: (ids) =>
      RadioGroup(h, {
        props: { value, items, disabled: field.disabled, invalid: field.invalid },
        onEmit: {
          Picked: (event) => {
            const picked = items.find((item) => item.value === event.value);

            return picked === undefined ? undefined : options.onSelect(picked.value);
          },
        },
        view: (group) =>
          group
            .root(field.group(h.div.class("m-0 box-border flex w-full min-w-0 flex-wrap gap-2")))
            .style({ "--fd-radio-cards-row": rowWidth(items) })
            .children(
              items.map((item) => {
                const checked = item.value === value;
                const disabled = field.disabled || item.disabled === true;
                const labelId = ids.id("label", item.value);
                const detailId = ids.id("detail", item.value);
                const ink = disabled ? "text-muted" : "text-ink";

                let element = h.button
                  .class(card)
                  .class(
                    invalid ? "border-danger" : checked ? "border-accent" : "border-control",
                    disabled ? "cursor-default" : "cursor-pointer active:bg-fill",
                    !disabled && !checked && "hover:bg-tint",
                  )
                  .attr("aria-labelledby", labelId);

                if (item.detail !== undefined) {
                  element = element.attr("aria-describedby", detailId);
                }

                return group
                  .radio({ element: field.part(element), value: item.value })
                  .key(item.value)
                  .children(
                    h.span
                      .class(slot)
                      .attr("aria-hidden", "true")
                      .children(
                        h.span
                          .class(mark)
                          .class(
                            checked ? "border-accent bg-accent" : "border-control bg-surface",
                            disabled && "opacity-50",
                          )
                          .children(
                            h.span
                              .class(dot)
                              .class(
                                checked
                                  ? "scale-100 opacity-100"
                                  : "opacity-0 motion-safe:scale-50",
                              ),
                          ),
                      ),
                    item.icon !== undefined &&
                      h.span
                        .class(slot)
                        .class(ink)
                        .children(Icon(h, { icon: item.icon })),
                    h.span
                      .class("grid min-w-0 flex-1 grid-cols-1 gap-0.5")
                      .children(
                        h.span
                          .id(labelId)
                          .class(words)
                          .class("font-semibold", ink)
                          .children(h.span.attr("dir", "auto").children(item.label)),
                        item.detail !== undefined &&
                          h.span
                            .id(detailId)
                            .class(words)
                            .class("text-caption text-muted")
                            .children(h.span.attr("dir", "auto").children(item.detail)),
                      ),
                  );
              }),
            ),
      }),
  });
};
