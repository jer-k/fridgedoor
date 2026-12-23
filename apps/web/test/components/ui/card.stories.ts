import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { CardCases } from "./card.cases.ts";

const action = fromCase(CardCases.action);

const meta: Meta = {
  title: "Library/Layout/Card",
  component: componentStory(action.component),
  args: action.args,
  argTypes: {
    title: { control: "text" },
    headingLevel: { control: "radio", options: [2, 3, 4, 5, 6] },
    action: { control: "text" },
    items: { control: "object" },
    narrow: { control: "boolean" },
  },
};

export default meta;

/** Change the title, heading level, action and contents with Controls. */
export const Card: StoryObj = {};
