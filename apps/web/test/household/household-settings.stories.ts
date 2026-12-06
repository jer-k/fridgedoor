import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { HouseholdSettingsNoDeps } from "../../src/household/household-settings.ts";
import { HouseholdCases } from "./household-settings.cases.ts";

const households = {
  "Ada and Max": fromCase(HouseholdCases.members).layer,
  Empty: fromCase(HouseholdCases.empty).layer,
};

type Args = { readonly density?: "wall"; readonly household: keyof typeof households };

const meta: Meta<Args> = {
  title: "Household/Settings",
  globals: { theme: "light" },
  component: componentStory(fromCase(HouseholdCases.members).component, {
    target: HouseholdSettingsNoDeps,
  }),
  args: { household: "Ada and Max" },
  parameters: { effect: { layer: ({ household }) => households[household] } },
  argTypes: {
    household: {
      description: "The members the fake API serves.",
      control: { type: "inline-radio" },
      options: Object.keys(households),
    },
  },
};

export default meta;

/** Household members: add, rename, recolour and remove them. */
export const Settings: StoryObj<Args> = {};
