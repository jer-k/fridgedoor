import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { alertTones } from "../../../src/components/ui/alert.ts";
import { AlertCases } from "./alert.cases.ts";

const action = fromCase(AlertCases.action);

const meta: Meta = {
  title: "Library/Feedback/Alert",
  component: componentStory(action.component),
  args: action.args,
  argTypes: {
    tone: { control: "radio", options: alertTones },
    title: { control: "text" },
    message: { control: "text" },
    action: { control: "text" },
    live: { control: "boolean" },
    afterPress: { control: "boolean" },
    narrow: { control: "boolean" },
  },
};

export default meta;

/** Change the tone, text, action and arrival with Controls. */
export const Alert: StoryObj = {};
