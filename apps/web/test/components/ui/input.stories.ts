import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { inputKinds } from "../../../src/components/ui/input.ts";
import { InputCases } from "./input.cases.ts";

const filled = fromCase(InputCases.hint);

const meta: Meta = {
  title: "Library/Forms/Input",
  component: componentStory(filled.component),
  args: filled.args,
  argTypes: {
    label: { control: "text" },
    value: { control: "text" },
    kind: {
      control: "radio",
      options: inputKinds,
      description: "Choose numeric for whole numbers or decimal for amounts with a fraction.",
    },
    placeholder: { control: "text" },
    hint: { control: "text" },
    error: { control: "text" },
    formOnly: {
      type: "boolean",
      control: "boolean",
      description: "Try a sample code held by the browser. Ignores the value and kind controls.",
    },
    optional: { control: "boolean" },
    disabled: { type: "boolean", control: "boolean" },
    readOnly: { control: "boolean" },
    labelHidden: { control: "boolean" },
    enterKey: { control: "select", options: ["done", "next", "search", "send"] },
    narrow: { control: "boolean" },
    pair: { control: "boolean" },
  },
};

export default meta;

/** Change the kind, text and state with Controls. */
export const Input: StoryObj = {};
