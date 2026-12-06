import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { MonthGrid } from "../../src/ui/month.ts";
import { MonthDemoCases } from "./month-demo.cases.ts";

const meta: Meta = {
  title: "Calendar/Month",
  component: componentStory(fromCase(MonthDemoCases.gallery).component, { target: MonthGrid }),
  parameters: { effect: { globalArgs: { look: "look" } } },
};

export default meta;

/** A household calendar page in the toolbar's look: the month, a mini month and the day's plans. */
export const HouseholdCalendar: StoryObj = {};
