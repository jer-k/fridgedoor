import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { IconButtonCases } from "./icon-button.cases.ts";

const action = fromCase(IconButtonCases.action);

const meta: Meta = {
  title: "App/Components/Icon button",
  component: componentStory(action.component),
  args: action.args,
  argTypes: {
    action: { control: "radio", options: ["add", "pin"] },
    disabled: { control: "boolean" },
    pressed: { table: { disable: true } },
  },
};

export default meta;

/** Add an event or toggle its pin using an icon-only button. */
export const IconButton: StoryObj = { name: "Icon button" };
