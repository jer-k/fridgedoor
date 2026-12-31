import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { buttonVariants } from "../../../src/components/ui/button.ts";
import { ButtonCases } from "./button.cases.ts";
import { iconGlyphs } from "./icons.ts";

const gallery = fromCase(ButtonCases.gallery);

const primary = fromCase(ButtonCases.primary);

const icons = ["", ...iconGlyphs.keys()];

const meta: Meta = {
  title: "App/Components/UI/Button",
  component: componentStory(gallery.component),
  args: gallery.args,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery.args,
        Playground: primary.args,
        Primary: primary.args,
        Secondary: fromCase(ButtonCases.secondary).args,
        Quiet: fromCase(ButtonCases.quiet).args,
        Danger: fromCase(ButtonCases.danger).args,
        "With icons": fromCase(ButtonCases.icons).args,
        "Icon only": fromCase(ButtonCases.iconOnly).args,
        Link: fromCase(ButtonCases.link).args,
        "Link opens a new tab": fromCase(ButtonCases.linkNewTab).args,
        Compact: fromCase(ButtonCases.compact).args,
        Disabled: fromCase(ButtonCases.disabled).args,
        Pending: fromCase(ButtonCases.pending).args,
        Dialog: fromCase(ButtonCases.dialog).args,
        "Icon-only dialog trigger": fromCase(ButtonCases.iconDialog).args,
        "New draft": fromCase(ButtonCases.newDraft).args,
        "Long label": fromCase(ButtonCases.long).args,
        "Unbroken label": fromCase(ButtonCases.unbroken).args,
      },
    },
  },
  argTypes: {
    label: { control: "text", if: { arg: "preset", neq: "Gallery" } },
    variant: {
      control: "radio",
      options: buttonVariants,
      if: { arg: "preset", neq: "Gallery" },
    },
    size: {
      control: "radio",
      options: ["standard", "compact"],
      if: { arg: "preset", neq: "Gallery" },
    },
    icon: { control: "select", options: icons, if: { arg: "preset", neq: "Gallery" } },
    iconOnly: { control: "boolean", if: { arg: "preset", neq: "Gallery" } },
    trailingIcon: {
      control: "select",
      options: icons,
      if: { arg: "preset", neq: "Gallery" },
    },
    accessibleLabel: { control: "text", if: { arg: "preset", neq: "Gallery" } },
    href: { control: "text", if: { arg: "preset", neq: "Gallery" } },
    newTab: { control: "boolean", if: { arg: "preset", neq: "Gallery" } },
    disabled: {
      control: "boolean",
      type: "boolean",
      if: { arg: "preset", neq: "Gallery" },
    },
    pending: { control: "boolean", if: { arg: "preset", neq: "Gallery" } },
    keepFocusWhenDisabled: { control: "boolean", if: { arg: "iconOnly", truthy: true } },
    opensDialog: { control: "boolean", if: { arg: "preset", neq: "Gallery" } },
    newDraft: {
      control: "boolean",
      type: "boolean",
      if: { arg: "preset", neq: "Gallery" },
    },
    kitTrigger: { control: "boolean", if: { arg: "preset", neq: "Gallery" } },
    narrow: { control: "boolean", if: { arg: "preset", neq: "Gallery" } },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Button: StoryObj = {};
