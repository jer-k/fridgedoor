import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { expect, within } from "storybook/test";
import { badgeTones } from "../../../src/components/ui/badge.ts";
import { BadgeCases, collectionLabel } from "./badge.cases.ts";
import { iconGlyphs } from "./icons.ts";

const gallery = fromCase(BadgeCases.gallery);

const late = fromCase(BadgeCases.warning);

const meta: Meta = {
  title: "App/Components/UI/Badge",
  component: componentStory(gallery.component),
  args: gallery.args,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery.args,
        Playground: late.args,
        Neutral: fromCase(BadgeCases.neutral).args,
        Accent: fromCase(BadgeCases.accent).args,
        Warning: fromCase(BadgeCases.warning).args,
        Danger: fromCase(BadgeCases.danger).args,
        Count: fromCase(BadgeCases.count).args,
        "Long label": fromCase(BadgeCases.long).args,
        "Unbroken label": fromCase(BadgeCases.unbroken).args,
      },
    },
  },
  argTypes: {
    label: { control: "text", if: { arg: "preset", neq: "Gallery" } },
    tone: {
      control: "radio",
      options: badgeTones,
      if: { arg: "preset", neq: "Gallery" },
    },
    icon: {
      control: "select",
      options: ["", ...iconGlyphs.keys()],
      if: { arg: "preset", neq: "Gallery" },
    },
    narrow: { control: "boolean", if: { arg: "preset", neq: "Gallery" } },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Badge: StoryObj = {
  play: async ({ args, canvasElement }) => {
    if (args["gallery"] !== true) return;

    const canvas = within(canvasElement);
    const constrained = await canvas.findByText(collectionLabel);
    await canvasElement.ownerDocument.fonts.ready;
    await expect(constrained.scrollWidth).toBeLessThanOrEqual(constrained.clientWidth + 1);
  },
};
