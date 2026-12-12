import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { StatusBadgeCases } from "./status-badge.cases.ts";

const connected = fromCase(StatusBadgeCases.connected);

const meta: Meta = {
  title: "App/Status Badge",
  component: componentStory(connected.component),
  args: connected.args,
  argTypes: {
    label: { control: "text" },
    tone: { control: "inline-radio", options: ["neutral", "positive", "warning"] },
    marker: { control: "boolean" },
    direction: { control: "inline-radio", options: ["ltr", "rtl"] },
  },
  parameters: {
    effect: {
      presets: {
        Connected: connected.args,
        Waiting: fromCase(StatusBadgeCases.waiting).args,
        "Needs attention": fromCase(StatusBadgeCases.warning).args,
        "Long right-to-left label": fromCase(StatusBadgeCases["long-rtl"]).args,
      },
    },
  },
};

export default meta;

/** A calendar connection label with controls for its visual treatment. */
export const CalendarConnection: StoryObj = {};
