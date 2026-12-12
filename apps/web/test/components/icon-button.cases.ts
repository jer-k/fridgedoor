import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { IconButton } from "../../src/components/icon-button.ts";

export const IconButtonExample = Html.component({
  name: "IconButtonExample",
  props: Schema.Struct({
    action: Schema.Literals(["add", "pin"]),
    disabled: Schema.Boolean,
  }),
  model: Schema.Struct({ activations: Schema.Int }),
  message: Schema.Literal("PressedIconButton"),
}).make({
  init: () => ({ activations: 0 }),
  update: ($) => $.evolve({ activations: $.model.activations + 1 }),
  view: (h, model) => {
    const pin = h.props.action === "pin";

    return h.div
      .style({ display: "flex", alignItems: "center", gap: "0.75rem", padding: "1rem" })
      .children(
        IconButton(h, {
          label: pin ? "Pin event" : "Add event",
          icon: h.svg
            .attrs({
              viewBox: "0 0 24 24",
              width: "1.25em",
              height: "1.25em",
              fill: "none",
              stroke: "currentColor",
              "stroke-width": "2",
              "stroke-linecap": "round",
              "stroke-linejoin": "round",
            })
            .children(h.path.attr("d", pin ? "M9 4h6v7l3 4H6l3-4V4m3 11v5" : "M12 5v14M5 12h14")),
          disabled: h.props.disabled,
          pressed: pin ? model.activations % 2 === 1 : undefined,
          onPress: "PressedIconButton",
        }),
        h.output(`Activations: ${model.activations}`),
      );
  },
});

export const iconButtonExamples = {
  action: { props: { action: "add", disabled: false } },
  toggle: { props: { action: "pin", disabled: false } },
  disabled: { props: { action: "pin", disabled: true } },
} as const;

export const IconButtonCases = Case.make(IconButtonExample, iconButtonExamples);
