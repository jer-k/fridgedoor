import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { TabsCases } from "./tabs.cases.ts";

const three = fromCase(TabsCases.three);

const meta: Meta = {
  title: "Library/Actions/Tabs",
  component: componentStory(three.component),
  args: three.args,
  argTypes: {
    label: { control: "text" },
    tabs: { control: "object" },
    narrow: { control: "boolean" },
    rtl: { control: "boolean" },
    action: { control: "boolean" },
  },
};

export default meta;

/** Change the tabs, their width and their direction with Controls. */
export const Tabs: StoryObj = {};
