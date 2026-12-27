import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { DateInputCases } from "./date-input.cases.ts";

const filled = fromCase(DateInputCases.filled);

const meta: Meta = {
  title: "Library/Forms/Date input",
  component: componentStory(filled.component),
  args: filled.args,
  argTypes: {
    label: { control: "text" },
    value: { control: "text" },
    today: { control: "text" },
    min: { control: "text" },
    max: { control: "text" },
    hint: { control: "text" },
    error: { control: "text" },
    locale: { control: "text" },
    required: { control: "boolean" },
    optional: { control: "boolean" },
    disabled: { control: "boolean" },
    layout: {
      control: "select",
      options: ["field", "narrow", "pair", "rtl", "form", "dialog", "sheet", "lowDialog"],
    },
  },
};

export default meta;

/** Type a partial date and press Enter to check it, then reselect the original day to replace it. */
export const DateInput: StoryObj = {};
