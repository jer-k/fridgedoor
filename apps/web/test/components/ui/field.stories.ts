import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { FieldCases } from "./field.cases.ts";

const input = fromCase(FieldCases.hint);

const meta: Meta = {
  title: "Library/Forms/Field",
  component: componentStory(input.component),
  args: input.args,
  argTypes: {
    fixture: {
      control: "radio",
      options: [
        "input",
        "textarea",
        "shared",
        "checkboxes",
        "radios",
        "select",
        "switch",
        "checkbox",
      ],
    },
    label: { control: "text" },
    hint: { control: "text" },
    error: { control: "text" },
    invalid: { type: "boolean", control: "boolean" },
    optional: { control: "boolean" },
    disabled: { control: "boolean" },
    labelHidden: { control: "boolean" },
    narrow: { control: "boolean" },
    pair: { control: "boolean" },
    stacked: { control: "boolean" },
  },
};

export default meta;

/** Change the control inside, the text and the state with Controls. */
export const Field: StoryObj = {};
