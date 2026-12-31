import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { ColorPicker } from "../../../src/components/ui/color-picker.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import type { Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({ PickedColor: { key: Schema.String, value: Schema.String } });

export const colorPickerExampleProps = Schema.Struct({
  value: Schema.String,
  disabled: Schema.optional(Schema.Boolean),
});

export const ColorPickerExample = Html.component({
  name: "ColorPickerExample",
  props: colorPickerExampleProps,
  model: Schema.NullOr(Schema.String),
  message: Message,
}).make({
  init: () => null,
  update: { PickedColor: (_, { value }) => value },
  view: (h, picked) =>
    ColorPicker(h, {
      key: "color",
      value: picked ?? h.props.value,
      disabled: h.props.disabled,
      onSelect: (value) => Message.PickedColor({ key: "color", value }),
    }),
});

export const colorPickerExamples = {
  forest: { props: { value: "#27634c" } },
  custom: { props: { value: "#AB407D" } },
  disabled: { props: { value: "#d7a235", disabled: true } },
} as const;

export const ColorPickerCases = Case.make(ColorPickerExample, colorPickerExamples);

export const ColorPickerShowcase = Html.component({
  name: "ColorPickerShowcase",
  model: Schema.Record(Schema.String, Schema.String),
  message: Message,
}).make({
  init: () => ({}),
  update: { PickedColor: ($, { key, value }) => ({ ...$.model, [key]: value }) },
  view: (h, picks) => {
    const show = (key: keyof typeof colorPickerExamples, heading: string) => {
      const props = colorPickerExamples[key].props;

      return h.section
        .key(key)
        .attr("aria-label", heading)
        .class("grid min-w-0 gap-2")
        .children(
          Heading(h, { level: 3, children: [heading] }),
          ColorPicker(h, {
            key,
            ...props,
            value: picks[key] ?? props.value,
            onSelect: (value) => Message.PickedColor({ key, value }),
          }),
        );
    };

    return h.div
      .class("mx-auto grid w-full min-w-0 max-w-5xl gap-5")
      .children(
        show("forest", "Palette color"),
        show("custom", "Custom color"),
        show("disabled", "Disabled"),
      );
  },
});

export const showcase: Showcase = {
  group: "Forms",
  name: "Color picker",
  component: ColorPickerShowcase,
};
