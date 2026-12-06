import { Pager } from "@fridgedoor/components/pager";
import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { WeekPagerCases } from "./paged-week.cases.ts";

const meta: Meta = {
  title: "Recipes/Paged week",
  component: componentStory(fromCase(WeekPagerCases["time-grid"]).component, { target: Pager }),
};

export default meta;

/** Weeks of time grids, swiped sideways while each page scrolls on its own. */
export const WeekPager: StoryObj = { name: "Week pager" };
