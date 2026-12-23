import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { linkButtonVariants } from "../../../src/components/ui/link-button.ts";
import { iconGlyphs } from "./icons.ts";
import { LinkButtonCases } from "./link-button.cases.ts";

const primary = fromCase(LinkButtonCases.primary);

const icons = ["", ...iconGlyphs.keys()];

const meta: Meta = {
  title: "Library/Actions/Link button",
  component: componentStory(primary.component),
  args: primary.args,
  argTypes: {
    label: { control: "text" },
    href: { control: "text" },
    variant: { control: "radio", options: linkButtonVariants },
    icon: { control: "select", options: icons },
    trailingIcon: { control: "select", options: icons },
    accessibleLabel: { control: "text" },
    newTab: { control: "boolean" },
    narrow: { control: "boolean" },
  },
};

export default meta;

/** Change the label, destination, variant and icons with Controls. */
export const LinkButton: StoryObj = {};
