import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import type { MonthGridProps } from "../../src/components/month-grid.ts";
import { MonthGridCases } from "./month-grid.cases.ts";

const family = fromCase(MonthGridCases.family);

const meta: Meta<MonthGridProps> = {
  title: "App/Month grid",
  component: componentStory(family.component),
  parameters: {
    effect: {
      presets: {
        "Family calendar": family.args,
        "Busy day": fromCase(MonthGridCases.busy).args,
        Empty: fromCase(MonthGridCases.empty).args,
      },
      eventArgs: {
        PressedDay: ({ day }) => ({ selectedDay: day }),
        PressedOccurrence: ({ day, calendarId, occurrenceId }) => ({
          selectedOccurrence: { day, calendarId, occurrenceId },
        }),
        RequestedMonth: ({ month }) => ({ month }),
      },
      globalArgs: { density: "density" },
    },
  },
  argTypes: {
    occurrences: { table: { disable: true } },
    selectedOccurrence: { table: { disable: true } },
    labels: { table: { disable: true } },
    maxVisible: { control: { type: "range", min: 0, max: 5, step: 1 } },
  },
};

export default meta;

/** Explore week numbers, event lane limits and selection on a household calendar. */
export const HouseholdMonth: StoryObj<MonthGridProps> = {};
