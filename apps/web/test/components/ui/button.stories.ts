import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { buttonVariants } from "../../../src/components/ui/button.ts";
import { ButtonCases } from "./button.cases.ts";
import { iconGlyphs } from "./icons.ts";

const primary = fromCase(ButtonCases.primary);

const icons = ["", ...iconGlyphs.keys()];

const meta: Meta = {
  title: "Library/Actions/Button",
  component: componentStory(primary.component),
  args: primary.args,
  argTypes: {
    label: { control: "text" },
    variant: { control: "radio", options: buttonVariants },
    size: { control: "radio", options: ["standard", "compact"] },
    icon: { control: "select", options: icons },
    trailingIcon: { control: "select", options: icons },
    accessibleLabel: { control: "text" },
    disabled: { control: "boolean", type: "boolean" },
    pending: { control: "boolean" },
    opensDialog: { control: "boolean" },
    newDraft: { control: "boolean", type: "boolean" },
    kitTrigger: { control: "boolean" },
    narrow: { control: "boolean" },
  },
};

export default meta;

export const Button: StoryObj = {};
