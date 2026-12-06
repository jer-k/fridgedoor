import { Pager } from "@fridgedoor/carousel/pager";
import { componentStory, fromCase, type Meta, type StoryObj } from "@fridgedoor/storybook";
import { MonthPagerCases } from "./month-pager.cases.ts";

const meta: Meta = {
  title: "Calendar/Month pager",
  component: componentStory(fromCase(MonthPagerCases.swipe).component, { target: Pager }),
};

export default meta;

/** Previous, current and next months, swiped or paged with buttons. */
export const MonthPager: StoryObj = { name: "Month pager" };
