import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { EmptyStateCases } from "./empty-state.cases.ts";
import { iconGlyphs } from "./icons.ts";

const everything = fromCase(EmptyStateCases.everything);

const icons = ["", ...iconGlyphs.keys()];

const meta: Meta = {
  title: "Library/Feedback/Empty state",
  component: componentStory(everything.component),
  args: everything.args,
  argTypes: {
    title: { control: "text" },
    message: { control: "text" },
    icon: { control: "select", options: icons },
    action: { control: "text" },
    card: { control: "boolean" },
    narrow: { control: "boolean" },
  },
};

export default meta;

/** Change the text, icon and action with Controls. */
export const EmptyState: StoryObj = {};
