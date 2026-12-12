import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import type { Component } from "effect/ui";
import { DateNavigatorCases } from "./date-navigator.cases.ts";

const week = fromCase(DateNavigatorCases.week);

type Args = Component.Props<typeof week.component>;

const meta: Meta<Args> = {
  title: "App/Date navigator",
  component: componentStory(week.component),
  args: week.args,
  parameters: {
    effect: {
      presets: {
        Week: week.args,
        Day: fromCase(DateNavigatorCases.day).args,
        Month: fromCase(DateNavigatorCases.month).args,
        "Right to left": fromCase(DateNavigatorCases.rtl).args,
      },
    },
  },
  argTypes: {
    previousRange: { control: "text" },
    todayRange: { control: "text" },
    nextRange: { control: "text" },
    previousLabel: { control: "text" },
    nextLabel: { control: "text" },
    todayLabel: { control: "text" },
    direction: { control: "inline-radio", options: ["ltr", "rtl"] },
    density: { table: { disable: true }, control: false },
  },
};

export default meta;

/** A controlled navigation header for a day, week or month. */
export const DateNavigator: StoryObj<Args> = { name: "Date navigator" };
