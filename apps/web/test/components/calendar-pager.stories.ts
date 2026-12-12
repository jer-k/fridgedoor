import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { CalendarPagerCases } from "./calendar-pager.cases.ts";

const months = fromCase(CalendarPagerCases.months);

const meta: Meta = {
  title: "App/Components/Calendar pager",
  component: componentStory(months.component),
  args: months.args,
  argTypes: {
    direction: { control: "inline-radio", options: ["ltr", "rtl"] },
    acceptRequests: { name: "Accept pager requests", control: "boolean" },
    nativeScroller: { name: "Native schedule scrolling", control: "boolean" },
  },
  parameters: {
    effect: {
      presets: {
        Months: months.args,
        "Right to left": fromCase(CalendarPagerCases.rtl).args,
        "Native schedule scrolling": fromCase(CalendarPagerCases["native-scroller"]).args,
        "Held period": fromCase(CalendarPagerCases["held-period"]).args,
      },
    },
  },
};

export default meta;

/** Swipe or page through synthetic calendar months with independent navigation buttons. */
export const Months: StoryObj = {};
