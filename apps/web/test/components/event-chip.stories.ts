import type { Component } from "effect/ui";
import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { EventChipCases, type EventChipExample } from "./event-chip.cases.ts";

type Args = Component.Props<typeof EventChipExample>;

const timed = fromCase(EventChipCases.timed);

const meta: Meta<Args> = {
  title: "App/Event chip",
  component: componentStory(timed.component),
  args: timed.args,
  argTypes: {
    title: { control: "text" },
    time: { control: "text" },
    colour: { control: "text", description: "Calendar colour in #rgb or #rrggbb format" },
    marker: { control: "boolean" },
    inButton: { control: "boolean" },
    buttonLabel: { control: "text" },
  },
  parameters: {
    effect: {
      presets: {
        Timed: timed.args,
        "All-day overflow": fromCase(EventChipCases["all-day"]).args,
        "Long title": fromCase(EventChipCases["long-title"]).args,
      },
    },
  },
};

export default meta;

/** Event text displayed in a native button or a date's overflow list. */
export const CalendarEvent: StoryObj<Args> = {};
