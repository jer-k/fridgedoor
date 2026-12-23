import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { SectionCases } from "./section.cases.ts";

const both = fromCase(SectionCases.both);

const meta: Meta = {
  title: "Library/Layout/Section",
  component: componentStory(both.component),
  args: both.args,
  argTypes: {
    title: { control: "text" },
    detail: { control: "text" },
    headingLevel: { control: "select", options: [2, 3, 4, 5, 6] },
    actionLabel: { control: "text" },
    items: { control: "object" },
    narrow: { control: "boolean" },
  },
};

export default meta;

/** Change the title, detail, action and contents with Controls. */
export const Section: StoryObj = {};
