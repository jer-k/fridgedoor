import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Marquee } from "../src/marquee.ts";
import { MarqueeCases } from "./marquee.cases.ts";

const notices = fromCase(MarqueeCases.notices);

const meta: Meta = {
  title: "Components/Marquee",
  component: componentStory(notices.component, { target: Marquee }),
  args: notices.args,
  parameters: { styleLayers: "marquee" },
  argTypes: {
    short: { name: "Fitting content", control: "boolean" },
    speed: { control: { type: "range", min: 10, max: 180, step: 5 } },
  },
};

export default meta;

/** Compare fitting and overflowing notices and adjust playback speed. */
export const CommunityNotices: StoryObj = {};
