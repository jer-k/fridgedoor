import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { SwipeActions } from "../src/swipe-actions.ts";
import { SwipeActionsCases } from "./swipe-actions.cases.ts";

const meta: Meta = {
  title: "Components/SwipeActions",
  component: componentStory(fromCase(SwipeActionsCases.closed).component, { target: SwipeActions }),
  parameters: {
    styleLayers: "swipe-actions",
    effect: {
      presets: {
        Closed: fromCase(SwipeActionsCases.closed).args,
        Open: fromCase(SwipeActionsCases.open).args,
        RTL: fromCase(SwipeActionsCases.rtl).args,
      },
      key: ({ preset, initiallyOpen }) => `${preset}/${initiallyOpen}`,
    },
  },
  argTypes: {
    revealWidth: { control: { type: "number", min: 140, max: 220, step: 4 } },
    direction: { options: ["ltr", "rtl"], control: { type: "radio" } },
    ignorePinSwipe: { table: { disable: true } },
    scrollable: { table: { disable: true } },
  },
};

export default meta;

/** A reminder row with two actions and a toggle that stays available at either snap. */
export const Reminder: StoryObj = {};
