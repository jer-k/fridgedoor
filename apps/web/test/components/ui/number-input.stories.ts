import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { NumberInputCases } from "./number-input.cases.ts";

const filled = fromCase(NumberInputCases.filled);

const meta: Meta = {
  title: "Library/Forms/Number input",
  component: componentStory(filled.component),
  args: filled.args,
  argTypes: {
    label: { control: "text" },
    value: { control: "number" },
    min: { control: "number" },
    max: { control: "number" },
    step: { control: "number" },
    hint: { control: "text" },
    error: { control: "text" },
    optional: { control: "boolean" },
    disabled: { control: "boolean" },
    narrow: { control: "boolean" },
    pair: { control: "boolean" },
    form: { control: "boolean" },
  },
};

export default meta;

/** Change the number, limits and state with Controls. */
export const NumberInput: StoryObj = {};
