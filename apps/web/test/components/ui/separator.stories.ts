import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { SeparatorCases } from "./separator.cases.ts";

const labelled = fromCase(SeparatorCases.labelled);

const meta: Meta = {
  title: "Library/Display/Separator",
  component: componentStory(labelled.component),
  args: labelled.args,
  argTypes: {
    orientation: { control: "radio", options: ["horizontal", "vertical"] },
    label: { control: "text" },
    between: { control: "radio", options: ["text", "card", "buttons"] },
    narrow: { control: "boolean" },
  },
};

export default meta;

/** Change the direction, label and surroundings with Controls. A vertical line has no label. */
export const Separator: StoryObj = {};
