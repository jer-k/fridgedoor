import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { CheckboxCases } from "./checkbox.cases.ts";

const chores = fromCase(CheckboxCases.chores);

const meta: Meta = {
  title: "Library/Forms/Checkbox",
  component: componentStory(chores.component),
  args: chores.args,
  argTypes: {
    fixture: { control: "radio", options: ["field", "alone", "weekdays", "errands", "chores"] },
    label: { control: "text" },
    checked: { control: "boolean" },
    hint: { control: "text" },
    error: { control: "text" },
    disabled: { control: "boolean" },
    disabledChoice: { control: "text" },
    narrow: { control: "boolean" },
    rtl: { control: "boolean" },
    refuses: { control: "boolean" },
  },
};

export default meta;

export const Checkbox: StoryObj = {};
