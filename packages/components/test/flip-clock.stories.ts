import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { FlipClock, type FlipClockProps } from "../src/flip-clock.ts";
import { FlipClockCases } from "./flip-clock.cases.ts";

const fixture = fromCase(FlipClockCases.utc);

const meta: Meta<FlipClockProps> = {
  title: "Components/FlipClock",
  component: componentStory(fixture.component, { target: FlipClock }),
  args: { ...fixture.args, label: "Wall clock" },
  argTypes: {
    locale: { options: ["en-GB", "en-US", "fr-FR", "ar-EG"], control: "select" },
    timeZone: { options: ["UTC", "America/Los_Angeles", "Asia/Kathmandu"], control: "select" },
    hour12: { control: "boolean" },
    showSeconds: { control: "boolean" },
  },
  parameters: { styleLayers: "flip-clock", effect: { layer: fixture.layer } },
};

export default meta;

/** Watch the clock tick while changing the format, time zone, and CSS layers. */
export const WallClock: StoryObj<FlipClockProps> = { name: "FlipClock" };
