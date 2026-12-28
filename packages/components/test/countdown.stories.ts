import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Countdown } from "../src/countdown.ts";
import { CountdownCases } from "./countdown.cases.ts";

const kitchen = fromCase(CountdownCases.kitchen);

const stretch = fromCase(CountdownCases.stretch);

const meta: Meta = {
  title: "Components/Countdown",
  component: componentStory(stretch.component, { target: Countdown }),
  parameters: {
    effect: { presets: { Stretch: stretch.args, Kitchen: kitchen.args } },
  },
};

export default meta;

export const Timer: StoryObj = {};
