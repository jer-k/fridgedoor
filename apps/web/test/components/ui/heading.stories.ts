import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { headingLevels, headingSizes } from "../../../src/components/ui/heading.ts";
import { HeadingCases } from "./heading.cases.ts";

const base = fromCase(HeadingCases.plain);

const meta: Meta = {
  title: "Library/Display/Heading",
  component: componentStory(base.component),
  args: base.args,
  argTypes: {
    text: { control: "text" },
    level: { control: "select", options: headingLevels },
    size: { control: "radio", options: headingSizes },
    id: { control: "text" },
    narrow: { control: "boolean" },
    rtl: { control: "boolean" },
  },
};

export default meta;

/** Change the level, size and words with Controls. */
export const Heading: StoryObj = {};
