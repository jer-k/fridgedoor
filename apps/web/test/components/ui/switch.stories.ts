import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { SwitchCases } from "./switch.cases.ts";

const input = fromCase(SwitchCases.on);

const meta: Meta = {
  title: "Library/Forms/Switch",
  component: componentStory(input.component),
  args: input.args,
  argTypes: {
    label: { control: "text" },
    checked: { control: "boolean" },
    hint: { control: "text" },
    error: { control: "text" },
    disabled: { control: "boolean" },
    labelHidden: { control: "boolean" },
    narrow: { control: "boolean" },
    rtl: { control: "boolean" },
    refuses: { control: "boolean" },
  },
};

export default meta;

/** Change the text and the state with Controls. */
export const Switch: StoryObj = {};
