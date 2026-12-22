import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { badgeTones } from "../../../src/components/ui/badge.ts";
import { BadgeCases } from "./badge.cases.ts";
import { iconGlyphs } from "./icons.ts";

const late = fromCase(BadgeCases.warning);

const meta: Meta = {
  title: "Library/Feedback/Badge",
  component: componentStory(late.component),
  args: late.args,
  argTypes: {
    label: { control: "text" },
    tone: { control: "radio", options: badgeTones },
    icon: { control: "select", options: ["", ...iconGlyphs.keys()] },
    narrow: { control: "boolean" },
  },
};

export default meta;

/** Change the label, tone and icon with Controls. */
export const Badge: StoryObj = {};
