import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { ReminderSettingsCases } from "./reminder-settings.cases.ts";

const presets = {
  "Opt-in off": fromCase(ReminderSettingsCases.off),
  "Overnight quiet hours": fromCase(ReminderSettingsCases.overnight),
};

type Args = (typeof presets)["Opt-in off"]["args"] & { readonly preset: keyof typeof presets };

const meta: Meta<Args> = {
  title: "Display/Reminder settings",
  component: componentStory(presets["Opt-in off"].component),
  args: { ...presets["Opt-in off"].args, preset: "Overnight quiet hours" },
  parameters: { effect: { layer: ({ preset }) => presets[preset].layer } },
  argTypes: {
    id: { control: false },
    unavailable: { control: false },
    preset: { control: "inline-radio", options: Object.keys(presets) },
  },
};

export default meta;

export const ReminderSettings: StoryObj<Args> = {};
