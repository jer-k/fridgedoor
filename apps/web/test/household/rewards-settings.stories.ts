import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { RewardsSettingsCases } from "./rewards-settings.cases.ts";

const example = fromCase(RewardsSettingsCases.household);

type Args = typeof example.args;

const meta: Meta<Args> = {
  title: "Household/Member rewards",
  component: componentStory(example.component),
  args: example.args,
  parameters: { effect: { layer: example.layer } },
  argTypes: { locale: { control: false }, wall: { control: "boolean" } },
};

export default meta;

/** Open Manage rewards to see the catalog, a reached goal, and a prior member’s receipt. */
export const MemberRewards: StoryObj<Args> = {};
