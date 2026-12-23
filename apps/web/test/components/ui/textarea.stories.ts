import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { TextareaCases } from "./textarea.cases.ts";

const filled = fromCase(TextareaCases.hint);

const meta: Meta = {
  title: "Library/Forms/Textarea",
  component: componentStory(filled.component),
  args: filled.args,
  argTypes: {
    label: { control: "text" },
    value: { control: "text" },
    placeholder: { control: "text" },
    hint: { control: "text" },
    error: { control: "text" },
    optional: { control: "boolean" },
    disabled: { control: "boolean" },
    readOnly: { control: "boolean" },
    rows: { control: "number" },
    maxLength: { control: "number" },
    narrow: { control: "boolean" },
    pair: { control: "boolean" },
    dialog: { control: "boolean" },
  },
};

export default meta;

/** Change the text, lines and state with Controls. */
export const Textarea: StoryObj = {};
