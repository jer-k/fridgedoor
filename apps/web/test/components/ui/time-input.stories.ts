import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { TimeInputCases } from "./time-input.cases.ts";

const filled = fromCase(TimeInputCases.filled);

const meta: Meta = {
  title: "Library/Forms/Time input",
  component: componentStory(filled.component),
  args: filled.args,
  argTypes: {
    label: { control: "text" },
    value: { control: "text" },
    hint: { control: "text" },
    error: { control: "text" },
    locale: { control: "text" },
    optional: { control: "boolean" },
    disabled: { control: "boolean" },
    required: { control: "boolean" },
    layout: {
      control: "select",
      options: ["field", "narrow", "pair", "rtl", "form", "dialog", "sheet", "lowDialog"],
    },
  },
};

export default meta;

/** Change the time, locale and layout with Controls. */
export const TimeInput: StoryObj = {};
