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

export const HiddenText: StoryObj = {};
