import { headlessStory, type Meta, type StoryObj } from "@fridgedoor/storybook-effect-ui";
import { MiniMonth, type MiniMonthProps } from "../../src/ui/mini-month.ts";
import { busyMonth, MiniMonthMarkup } from "./mini-month.cases.ts";

const meta: Meta<MiniMonthProps> = {
  title: "Calendar/Mini month",
  component: headlessStory(MiniMonth, (h, miniMonth) => MiniMonthMarkup(h, miniMonth)),
  args: busyMonth,
  parameters: {
    effect: {
      eventArgs: {
        PressedDay: ({ day }) => ({ selectedDay: day }),
        RequestedMonth: ({ month }) => ({ month }),
      },
    },
  },
  argTypes: { labels: { table: { disable: true } } },
};

export default meta;

/** A compact month navigator that marks busy days. */
export const MiniMonthNavigator: StoryObj<MiniMonthProps> = { name: "Mini month" };
