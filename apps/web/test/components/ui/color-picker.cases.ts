import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { ColorPicker } from "../../../src/components/ui/color-picker.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({ PickedColor: { key: Schema.String, value: Schema.String } });

export const ColorPickerExample = Html.component({
  name: "ColorPickerExample",
  props: Schema.Struct({ value: Schema.String, disabled: Schema.optional(Schema.Boolean) }),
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

/** Show both preset and previously saved custom colors. */
export const ColorPickerShowcase = Html.component({
  name: "ColorPickerShowcase",
  model: Schema.Record(Schema.String, Schema.String),
  message: Message,
}).make({
  init: () => ({}),
  update: { PickedColor: ($, { key, value }) => ({ ...$.model, [key]: value }) },
  view: (h, picks) =>
    h.div.class("fd-showcase").children(
      ...Object.entries(colorPickerExamples).map(([key, { props }]) =>
        ShowcaseRow(
          h,
          key,
          ColorPicker(h, {
            key,
            ...props,
            value: picks[key] ?? props.value,
            onSelect: (value) => Message.PickedColor({ key, value }),
          }),
        ),
      ),
    ),
});

export const showcase: Showcase = {
  group: "Forms",
  name: "Color picker",
  component: ColorPickerShowcase,
};
