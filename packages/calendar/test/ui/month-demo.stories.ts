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
  component: componentStory(fromCase(MonthDemoCases.household).component, { target: MonthGrid }),
};

export default meta;

/** A household calendar page: the month, a mini month and the day's plans. */
export const HouseholdCalendar: StoryObj = {};
