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
  argTypes: { locale: { control: false } },
};

export default meta;

export const MemberRewards: StoryObj<Args> = {};
