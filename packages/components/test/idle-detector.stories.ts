import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { IdleDetector } from "../src/idle-detector.ts";
import { IdleDetectorCases } from "./idle-detector.cases.ts";

const zones = fromCase(IdleDetectorCases.zones);

const meta: Meta = {
  title: "Components/Idle Detector",
  component: componentStory(zones.component, { target: IdleDetector }),
  args: zones.args,
  parameters: {
    effect: {
      presets: { "Two zones": zones.args, Disabled: fromCase(IdleDetectorCases.disabled).args },
    },
  },
  argTypes: {
    idleAfterMs: { control: { type: "number", min: 1, step: 100 } },
  },
};

export default meta;

/** Wait for Idle, then type a schedule note, open a chore note, or reset the timer. */
export const ActivityZones: StoryObj = {};
