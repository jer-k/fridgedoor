import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { SegmentedControlCases } from "./segmented-control.cases.ts";

const three = fromCase(SegmentedControlCases.three);

const meta: Meta = {
  title: "Library/Actions/Segmented control",
  component: componentStory(three.component),
  args: three.args,
  argTypes: {
    label: { control: "text" },
    value: { control: "text" },
    options: { control: "object" },
    refuses: { control: "text" },
    narrow: { control: "boolean" },
    rtl: { control: "boolean" },
  },
};

export default meta;

/** Change the options, selection, width and direction with Controls. */
export const SegmentedControl: StoryObj = {};
