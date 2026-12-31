import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { RewardsProgressCases } from "./rewards-progress.cases.ts";

const example = fromCase(RewardsProgressCases.defaults);

type Args = typeof example.args;

const meta: Meta<Args> = {
  title: "Household/Rewards progress",
  component: componentStory(example.component),
  args: example.args,
  parameters: { effect: { layer: example.layer } },
  argTypes: {
    mode: { control: "inline-radio", options: ["routine", "today"] },
    density: { control: "inline-radio", options: [undefined, "wall"] },
    memberId: { control: false },
  },
};

export default meta;

export const MemberProgress: StoryObj<Args> = {};
