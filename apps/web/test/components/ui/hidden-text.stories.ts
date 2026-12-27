import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { HiddenTextCases } from "./hidden-text.cases.ts";

const base = fromCase(HiddenTextCases.status);

const meta: Meta = {
  title: "Library/Feedback/HiddenText",
  component: componentStory(base.component),
  args: base.args,
  argTypes: {
    label: { control: "text" },
  },
};

export default meta;

/** Press the button with a screen reader on to hear the hidden status. */
export const HiddenText: StoryObj = {};
