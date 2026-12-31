import { Schema } from "effect";
import type { View } from "effect/ui";
import { Html } from "effect/ui/html";
import { RadioGroup } from "effect/ui/kit";
import type { FieldGroupControl } from "./field.ts";
import { Icon, type IconGlyph } from "./icon.ts";

const card =
  "m-0 grow box-border flex min-h-target min-w-0 appearance-none items-start gap-3 rounded-control border border-solid bg-surface p-3 @max-3xs/radios:flex-wrap @max-3xs/radios:gap-1.5 @max-3xs/radios:px-1.5 text-start font-sans text-body touch-manipulation select-none tap-transparent transition-checkbox duration-press ease-out group-has-focus-visible/radios:duration-0 outline-0 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

const mark =
  "box-border grid size-6 place-items-center rounded-full border-checkbox border-solid transition-checkbox duration-press ease-out group-has-focus-visible/radios:duration-0";

const dot =
  "block size-2.5 rounded-full bg-on-accent transition-checkmark duration-press ease-out group-has-focus-visible/radios:duration-0 motion-reduce:transition-opacity forced-colors:bg-current forced-colors:forced-color-adjust-none";

const slot = "flex h-lh shrink-0 items-center";

const words = "block min-w-0 wrap-anywhere";

const RadioCardsIds = Html.component({
  name: "RadioCardsIds",
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => ({ id: (name: string, value: string) => p.id(name, value) }),
});

export type RadioCardsOption<Value extends string> = {
  readonly value: Value;
  readonly label: string;
  /** A line that explains the choice. It describes the radio. */
  readonly detail?: string | undefined;
  readonly icon?: IconGlyph | undefined;
  readonly disabled?: boolean | undefined;
};

/**
 * What a set of radio cards shows and does. There is no way to add classes or
 * styles: the cards share a row when the group has at least 12.5rem per option,
 * including gaps. Otherwise they stack.
 */
export type RadioCardsOptions<M, Value extends string> = {
  readonly field: FieldGroupControl;
  readonly value: NoInfer<Value> | null;
  readonly options: ReadonlyArray<RadioCardsOption<Value>>;
  readonly onSelect: (value: NoInfer<Value>) => NoInfer<M> | undefined;
};

/**
 * A single choice from a short list of visible options. Each may need a
 * line of explanation, such as who completes a chore. Pass null to start
 * with no selection. Use CheckboxGroup for several independent choices,
 * SegmentedControl for views of the same content and Select for a long list.
 *
 * The kit's RadioGroup has one Tab stop. Arrow keys move and select.
 * Draw it inside a Field with `kind: "group"` for its name, hint and error.
 */
export const RadioCards = <M, const Value extends string>(
  h: Html.H<M>,
  options: RadioCardsOptions<M, Value>,
): View.Child<M> => {
  const { field, value } = options;
  const items = options.options;
  const flexBasis = `calc((${items.length} * var(--fd-ui-spacing) * 50 - 100%) * 999)`;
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
            .root(
              field.group(
                h.div.class(
                  "@container/radios group/radios m-0 box-border flex w-full min-w-0 flex-wrap gap-2",
                ),
              ),
            )
            .children(
              items.map((item) => {
                const checked = item.value === value;
                const disabled = field.disabled || item.disabled === true;
                const labelId = ids.id("label", item.value);
                const detailId = ids.id("detail", item.value);
                const ink = disabled ? "text-muted" : "text-ink";

                let element = h.button
                  .class(card)
                  .style({ flexBasis })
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
                      .class("grid min-w-0 flex-1 grid-cols-1 gap-0.5 @max-3xs/radios:basis-16")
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
