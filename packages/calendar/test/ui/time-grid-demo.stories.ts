import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { TimeGrid } from "../../src/ui/time-grid.ts";
import { TimeGridDemos } from "./time-grid.cases.ts";

const meta: Meta = {
  title: "Calendar/Week & day",
  component: componentStory(fromCase(TimeGridDemos.household).component, { target: TimeGrid }),
  args: fromCase(TimeGridDemos.household).args,
  parameters: { effect: { globalArgs: { density: "density" } } },
  argTypes: { grid: { table: { disable: true } } },
};

export default meta;

/** A household's week. */
export const HouseholdWeek: StoryObj = {};
