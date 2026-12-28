import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { WeeklyGroceries } from "../../src/meals/weekly-groceries.ts";
import { WeeklyGroceriesCases } from "./weekly-groceries.cases.ts";

const example = fromCase(WeeklyGroceriesCases.household);

const meta: Meta = {
  title: "Household/Weekly groceries",
  component: componentStory(example.component, { target: WeeklyGroceries }),
  args: example.args,
  parameters: { effect: { layer: example.layer } },
};

export default meta;

export const Review: StoryObj = {};
