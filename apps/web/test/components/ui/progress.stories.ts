import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { ProgressCases } from "./progress.cases.ts";

const partly = fromCase(ProgressCases.partly);

const meta: Meta = {
  title: "Library/Feedback/Progress",
  component: componentStory(partly.component),
  args: partly.args,
  argTypes: {
    label: { control: "text" },
    value: { control: "number" },
    max: { control: "number" },
    valueText: { control: "text" },
    labelHidden: { type: "boolean", control: "boolean" },
    valueHidden: { type: "boolean", control: "boolean" },
    step: { control: "number" },
    narrow: { control: "boolean" },
    rightToLeft: { control: "boolean" },
  },
};

export default meta;

/** Change the label, value and value text with Controls. */
export const Progress: StoryObj = {};
