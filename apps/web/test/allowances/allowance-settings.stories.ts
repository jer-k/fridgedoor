import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { AllowanceSettingsCases } from "./allowance-settings.cases.ts";

const cases = {
  Household: fromCase(AllowanceSettingsCases.household),
  "Saved bonus without personal slots": fromCase(AllowanceSettingsCases.disableOnly),
  Empty: fromCase(AllowanceSettingsCases.empty),
  Unavailable: fromCase(AllowanceSettingsCases.unavailable),
};

type Args = typeof cases.Household.args & { readonly data: keyof typeof cases };

const meta: Meta<Args> = {
  title: "Household/Allowances",
  component: componentStory(cases.Household.component),
  args: { ...cases.Household.args, data: "Household" },
  parameters: { effect: { layer: ({ data }) => cases[data].layer } },
  argTypes: {
    locale: { control: false },
    timeZone: { control: false },
    wall: { control: "boolean" },
    data: { control: { type: "inline-radio" }, options: Object.keys(cases) },
  },
};

export default meta;

/** Open Manage allowances to compare two identically named completions, and review rates and ledger history. */
export const Settings: StoryObj<Args> = {};
