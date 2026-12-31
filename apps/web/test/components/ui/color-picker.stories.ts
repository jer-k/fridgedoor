import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  ColorPickerCases,
  ColorPickerExample,
  colorPickerExampleProps,
  colorPickerExamples,
  ColorPickerShowcase,
} from "./color-picker.cases.ts";

const ColorPickerStory = Html.component({
  name: "ColorPickerStory",
  props: Schema.Struct({
    ...colorPickerExampleProps.fields,
    value: Schema.optional(Schema.String),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) =>
    h.props.gallery === true
      ? ColorPickerShowcase(h, {})
      : ColorPickerExample(h, {
          props: {
            value: h.props.value ?? colorPickerExamples.forest.props.value,
            disabled: h.props.disabled,
          },
        }),
});

const gallery = { gallery: true };

const forest = fromCase(ColorPickerCases.forest);

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Color Picker",
  component: componentStory(ColorPickerStory, { target: ColorPickerExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => `${String(args["preset"])}:${String(args["value"])}`,
      presets: {
        Gallery: gallery,
        Playground: forest.args,
        "Palette color": forest.args,
        "Custom color": fromCase(ColorPickerCases.custom).args,
        Disabled: fromCase(ColorPickerCases.disabled).args,
      },
    },
  },
  argTypes: {
    value: { name: "Hex color", control: "text", if: example },
    disabled: { control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const ColorPicker: StoryObj = {};
