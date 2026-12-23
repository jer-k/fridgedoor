import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { StatCases } from "./stat.cases.ts";

const row = fromCase(StatCases.row);

const meta: Meta = {
  title: "Library/Display/Stat",
  component: componentStory(row.component),
  args: row.args,
  argTypes: {
    items: { control: "object" },
    narrow: { control: "boolean" },
  },
};

export default meta;

/** Change the values, labels and details with Controls. */
export const Stat: StoryObj = {};
