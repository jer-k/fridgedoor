import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { ToastCases, toastKinds } from "./toast.cases.ts";

const tones = fromCase(ToastCases.tones);

const meta: Meta = {
  title: "Library/Feedback/Toast",
  component: componentStory(tones.component),
  args: tones.args,
  argTypes: {
    kind: { control: "select", options: toastKinds },
    rtl: { control: "boolean" },
  },
};

export default meta;

/** Choose the buttons with Controls, then press one. */
export const Toast: StoryObj = {};
