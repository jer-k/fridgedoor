import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { ScreensaverCases } from "./screensaver-settings.cases.ts";

const presets = {
  Disabled: fromCase(ScreensaverCases.disabled),
  Enabled: fromCase(ScreensaverCases.enabled),
};

type Args = (typeof presets.Disabled)["args"] & { readonly preset: keyof typeof presets };

const meta: Meta<Args> = {
  title: "Display/Photo screensaver",
  component: componentStory(presets.Disabled.component),
  args: { ...presets.Disabled.args, preset: "Disabled" },
  parameters: { effect: { layer: ({ preset }) => presets[preset].layer } },
  argTypes: {
    id: { control: false },
    unavailable: { control: false },
    preset: { control: "inline-radio", options: Object.keys(presets) },
  },
};

export default meta;

export const PhotoScreensaver: StoryObj<Args> = {};
