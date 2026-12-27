import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { ColorPickerCases } from "./color-picker.cases.ts";

const example = fromCase(ColorPickerCases.forest);

const meta: Meta = {
  title: "Library/Forms/Color picker",
  component: componentStory(example.component),
  args: example.args,
  argTypes: { value: { control: "color" }, disabled: { control: "boolean" } },
};

export default meta;

/** Pick with arrows, open the native chooser or try a saved color outside the palette. */
export const ColorPicker: StoryObj = {};
