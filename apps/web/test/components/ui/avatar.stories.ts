import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { AvatarCases } from "./avatar.cases.ts";

const medium = fromCase(AvatarCases.medium);

const meta: Meta = {
  title: "Library/Display/Avatar",
  component: componentStory(medium.component),
  args: { ...medium.args, size: "medium", decorative: false, layout: "alone" },
  argTypes: {
    name: { control: "text" },
    color: { control: "text", description: "Three or six digit hex color." },
    size: { control: "inline-radio", options: ["small", "medium"] },
    decorative: { control: "boolean" },
    layout: { control: "select", options: ["alone", "beside", "text", "row"] },
  },
};

export default meta;

/** Change the name, color, size and surroundings with Controls. */
export const Avatar: StoryObj = {};
