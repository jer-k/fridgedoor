import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { buttonVariants } from "../../../src/components/ui/button.ts";
import { IconButtonCases } from "./icon-button.cases.ts";
import { iconGlyphs } from "./icons.ts";

const secondary = fromCase(IconButtonCases.secondary);

const meta: Meta = {
  title: "Library/Actions/Icon button",
  component: componentStory(secondary.component),
  args: secondary.args,
  argTypes: {
    label: { control: "text" },
    icon: { control: "select", options: [...iconGlyphs.keys()] },
    variant: { control: "radio", options: buttonVariants },
    disabled: { control: "boolean" },
    keepFocusWhenDisabled: { control: "boolean" },
    pending: { control: "boolean" },
    opensDialog: { control: "boolean" },
    kind: { control: "radio", options: ["week", "dialog", "disclosure", "lockable"] },
    narrow: { control: "boolean" },
  },
};

export default meta;

/**
 * Change the label, icon, variant and state with Controls. "disclosure" opens in
 * place. In "lockable", F2 on
 * "List options" turns it and the menu trigger off and on.
 */
export const IconButton: StoryObj = {};
