import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { ReminderInboxCases } from "./reminder-inbox.cases.ts";

const presets = {
  Active: fromCase(ReminderInboxCases.active),
  "Same title": fromCase(ReminderInboxCases.sameTitle),
  Busy: fromCase(ReminderInboxCases.busy),
  Empty: fromCase(ReminderInboxCases.empty),
};

type Args = (typeof presets)["Active"]["args"] & { readonly preset: keyof typeof presets };

const meta: Meta<Args> = {
  title: "Display/Reminder inbox",
  component: componentStory(presets.Active.component),
  args: { ...presets.Active.args, preset: "Active" },
  parameters: { effect: { layer: ({ preset }) => presets[preset].layer } },
  argTypes: {
    id: { control: false },
    timeZone: { control: false },
    wall: { control: false },
    active: { control: false },
    preset: { control: "inline-radio", options: Object.keys(presets) },
  },
};

export default meta;

export const ReminderInbox: StoryObj<Args> = {};
