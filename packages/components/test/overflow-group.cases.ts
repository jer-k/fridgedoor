import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Schema } from "effect";
import { OverflowGroup, OverflowGroupProps } from "../src/overflow-group.ts";

const widths = new Map([
  ["Water", "90px"],
  ["Trail map", "110px"],
  ["First aid", "86px"],
  ["Flashlight", "104px"],
]);

const ExampleProps = Schema.Struct({ ...OverflowGroupProps.fields, width: Schema.Natural });

const Message = UiSchema.TaggedEnum({ PressedItem: { id: Schema.String }, ClearedSelection: {} });

const OverflowGroupExample = Html.component({
  name: "OverflowGroupExample",
  props: ExampleProps,
  model: Schema.Struct({ pressed: Schema.NullOr(Schema.String) }),
  message: Message,
}).make({
  init: () => ({ pressed: null }),
  update: {
    PressedItem: ($, { id }) => $.evolve({ pressed: $.model.pressed === id ? null : id }),
    ClearedSelection: ($) => $.evolve({ pressed: null }),
  },
  view: (h, { pressed }) => {
    const { width, ...props } = h.props;

    const itemButton = (id: string, inlineSize?: string) =>
      h.button
        .key(id)
        .attrs({ type: "button", "aria-pressed": pressed === id ? "true" : "false" })
        .on("click", Message.PressedItem({ id }))
        .style({ inlineSize, minBlockSize: "44px" })
        .children(id);

    return h.div.children(
      h.div.style({ inlineSize: `${width}px`, maxInlineSize: "100%" }).children(
        OverflowGroup(h, {
          props,
          view: (overflowGroup) =>
            overflowGroup.root(h.section.class("packing-list-row")).children(
              overflowGroup.items.map(({ id, item }) =>
                item(h.div.key(id)).children(itemButton(id, widths.get(id))),
              ),
              overflowGroup
                .overflow(h.div)
                .children(
                  overflowGroup
                    .overflowSizer(h.span)
                    .children(h.span.style({ display: "block", inlineSize: "44px" })),
                  overflowGroup.overflowLabel(h.span).children(`+${overflowGroup.overflowCount}`),
                ),
              overflowGroup
                .status(h.span)
                .children(
                  overflowGroup.overflowCount === 0
                    ? ""
                    : `${overflowGroup.overflowCount} more ${overflowGroup.overflowCount === 1 ? "item" : "items"}`,
                ),
            ),
        }),
      ),
      h.button
        .attr("type", "button")
        .disabled(pressed === null)
        .on("click", Message.ClearedSelection())
        .style({ minBlockSize: "44px" })
        .children("Clear selection"),
      props.items.length === 0
        ? undefined
        : h.details.children(
            h.summary
              .style({ minBlockSize: "44px", alignContent: "center" })
              .children("All packing items"),
            h.div.class("packing-list-actions").children(props.items.map((id) => itemButton(id))),
          ),
    );
  },
});

const wide = { label: "Hike packing list", items: [...widths.keys()], width: 460, gap: 8 };

export const narrowProps = { ...wide, width: 268 };

/** Example packing list at several available widths. */
export const OverflowGroupCases = Case.make(OverflowGroupExample, {
  wide: { props: wide },
  narrow: { props: narrowProps },
  counter: { props: { ...wide, width: 52 } },
  empty: { props: { ...wide, items: [] } },
});
