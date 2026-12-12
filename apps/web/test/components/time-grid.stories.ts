import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { OrchardTimeGridCases } from "./time-grid.cases.ts";

const week = fromCase(OrchardTimeGridCases.week);

type Args = typeof week.args;

const meta: Meta<Args> = {
  title: "App/Time grid",
  component: componentStory(week.component),
  args: { ...week.args, slotMinutes: 30, maxAllDayLanes: 2 },
  parameters: {
    controls: { include: ["preset", "dayCount", "slotMinutes", "maxAllDayLanes"] },
    effect: {
      presets: {
        "Household week": { ...week.args, dayCount: 7 },
        "Three days": fromCase(OrchardTimeGridCases.narrow).args,
        "Busy day": { ...fromCase(OrchardTimeGridCases.day).args, dayCount: 1 },
        "Spring forward": { ...fromCase(OrchardTimeGridCases["spring-forward"]).args, dayCount: 1 },
      },
      layer: week.layer,
    },
  },
  argTypes: {
    dayCount: { control: { type: "number", min: 1, max: 7, step: 1 } },
    slotMinutes: { control: { type: "inline-radio" }, options: [15, 30, 60] },
    maxAllDayLanes: { control: { type: "number", min: 0, max: 4, step: 1 } },
  },
};

export default meta;

/** A household schedule with all-day bars, timed appointments and controlled selection. */
export const TimeGrid: StoryObj<Args> = { name: "Time grid" };
