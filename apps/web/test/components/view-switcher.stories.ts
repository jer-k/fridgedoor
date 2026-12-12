import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import type { Component } from "effect/ui";
import { CalendarView } from "../../src/components/view-switcher.ts";
import { ViewSwitcherCases } from "./view-switcher.cases.ts";

const standard = fromCase(ViewSwitcherCases.standard);

type Args = Component.Props<typeof standard.component>;

const meta: Meta<Args> = {
  title: "App/View switcher",
  component: componentStory(standard.component),
  parameters: {
    effect: {
      presets: { Standard: standard.args, RTL: fromCase(ViewSwitcherCases.rtl).args },
      key: ({ preset, initialView }) => `${preset}/${initialView}`,
    },
  },
  argTypes: {
    initialView: {
      control: "inline-radio",
      options: [...CalendarView.literals],
      description: "The selection when the example starts.",
    },
    direction: { control: "inline-radio", options: ["ltr", "rtl"] },
    label: { control: "text", description: "The accessible name of the radio group." },
    density: { table: { disable: true }, control: false },
    holdSelection: { table: { disable: true }, control: false },
  },
};

export default meta;

/** Select a calendar presentation and use the Density toolbar to try wall sizing. */
export const CalendarPresentation: StoryObj<Args> = { name: "Calendar presentation" };
