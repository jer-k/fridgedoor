import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { AppearanceCases } from "./appearance-settings.cases.ts";

const presets = {
  "System Orchard": fromCase(AppearanceCases.orchard),
  "Dark Plum": fromCase(AppearanceCases.plum),
};

type Args = (typeof presets)["System Orchard"]["args"] & { readonly preset: keyof typeof presets };

const meta: Meta<Args> = {
  title: "Display/Appearance",
  component: componentStory(presets["System Orchard"].component),
  args: { ...presets["System Orchard"].args, preset: "System Orchard" },
  parameters: { effect: { layer: ({ preset }) => presets[preset].layer } },
  argTypes: {
    id: { control: false },
    fallback: { control: false },
    unavailable: { control: false },
    preset: { control: "inline-radio", options: Object.keys(presets) },
  },
};

export default meta;

export const Appearance: StoryObj<Args> = {};
