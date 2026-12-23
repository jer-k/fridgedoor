import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { pageWidths } from "../../../src/components/ui/page.ts";
import { PageCases } from "./page.cases.ts";

const full = fromCase(PageCases.full);

const meta: Meta = {
  title: "Library/Layout/Page",
  component: componentStory(full.component),
  args: full.args,
  argTypes: {
    title: { control: "text" },
    width: { control: "radio", options: pageWidths },
    dinner: { control: "boolean" },
    wide: { control: "boolean" },
    long: { control: "boolean" },
    narrow: { control: "boolean" },
  },
};

export default meta;

/** Change the width and content with Controls. */
export const Page: StoryObj = {};
