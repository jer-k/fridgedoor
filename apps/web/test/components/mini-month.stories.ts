import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import type { MiniMonthProps } from "../../src/components/mini-month.ts";
import { OrchardMiniMonthCases } from "./mini-month.cases.ts";

const busyDays = fromCase(OrchardMiniMonthCases["busy-days"]);

const meta: Meta<MiniMonthProps> = {
  title: "App/Components/Mini month",
  component: componentStory(busyDays.component),
  args: busyDays.args,
  argTypes: {
    busyDays: { control: "object", description: "ISO dates that have scheduled events." },
    locale: { control: "select", options: ["en-US", "en-GB", "fr-FR"] },
    weekStartsOn: { control: "inline-radio", options: [0, 1, 6] },
    month: { table: { disable: true } },
    selectedDay: { table: { disable: true } },
    now: { table: { disable: true } },
    zone: { table: { disable: true } },
    labels: { table: { disable: true } },
  },
};

export default meta;

/** Browse months and select dates in a compact household calendar. */
export const MiniMonth: StoryObj<MiniMonthProps> = { name: "Mini month" };
