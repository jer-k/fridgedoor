import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { HouseholdTimeZoneSettingsNoDeps } from "../../src/household/household-time-zone-settings.ts";
import { HouseholdTimeZoneCases } from "./household-time-zone.cases.ts";

const states = {
  Device: fromCase(HouseholdTimeZoneCases.Device).layer,
  Configured: fromCase(HouseholdTimeZoneCases.Configured).layer,
  Unavailable: fromCase(HouseholdTimeZoneCases.Unavailable).layer,
};

type Args = { readonly density?: "wall"; readonly setting: keyof typeof states };

const meta: Meta<Args> = {
  title: "Household/Time zone",
  component: componentStory(fromCase(HouseholdTimeZoneCases.Device).component, {
    target: HouseholdTimeZoneSettingsNoDeps,
  }),
  args: { setting: "Device" },
  parameters: { effect: { layer: ({ setting }) => states[setting] } },
  argTypes: {
    setting: { control: { type: "inline-radio" }, options: Object.keys(states) },
  },
};

export default meta;

export const Settings: StoryObj<Args> = {};
