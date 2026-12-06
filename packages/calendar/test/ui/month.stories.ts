import { headlessStory, type Meta, type StoryObj } from "@fridgedoor/storybook-effect-ui";
import { MonthGrid, type MonthGridProps } from "../../src/ui/month.ts";
import { dstDay } from "./agenda.cases.ts";
import { apiaMonth, denseMonth, emptyMonth, householdMonth, MonthMarkup } from "./month.cases.ts";

const { weekStartsOn: _weekStartsOn, ...localeMonth } = householdMonth;

const meta: Meta<MonthGridProps> = {
  title: "Calendar/Month",
  component: headlessStory(MonthGrid, (h, monthGrid, { globals }) =>
    MonthMarkup(h, monthGrid, globals["density"] === "wall" ? "wall" : "standard"),
  ),
  parameters: {
    effect: {
      presets: {
        Household: householdMonth,
        Empty: emptyMonth,
        "Busy day": denseMonth,
        "Outside month": { ...emptyMonth, month: "2026-10", selectedDay: "2026-11-01" },
        "Monday first": { ...localeMonth, locale: "en-GB", showWeekNumbers: true },
        "DST transition": { ...emptyMonth, occurrences: dstDay.occurrences, maxVisible: 3 },
        "Samoa skipped date": apiaMonth,
      },
      eventArgs: {
        PressedDay: ({ day }) => ({ selectedDay: day }),
        RequestedMonth: ({ month, day }) => ({ month, selectedDay: day }),
      },
    },
  },
  argTypes: {
    occurrences: { table: { disable: true } },
    selectedOccurrence: { table: { disable: true } },
    labels: { table: { disable: true } },
  },
};

export default meta;

/** The month grid with a household's appointments. */
export const Month: StoryObj<MonthGridProps> = {};
