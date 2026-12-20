import { headlessStory, type Meta, type StoryObj } from "@fridgedoor/storybook-effect-ui";
import { calendarOccurrenceId, TimeGrid, type TimeGridProps } from "../../src/ui/time-grid.ts";
import {
  demos,
  dense,
  emptyGrid,
  fixedClock,
  foldGrid,
  gapGrid,
  multiDayGrid,
  TimeGridMarkup,
} from "./time-grid.cases.ts";

const clocks = {
  "Monday 10:15": fixedClock("2026-11-02T18:15:00Z"),
  "A week later": fixedClock("2026-11-12T18:15:00Z"),
};

type Args = TimeGridProps & { readonly clock: keyof typeof clocks };

const meta: Meta<Args> = {
  title: "Calendar/Week & day",
  component: headlessStory(TimeGrid, (h, timeGrid, { globals }) =>
    h.div
      .style({ display: "grid", height: "min(90dvh, 1000px)" })
      .children(
        TimeGridMarkup(h, timeGrid, globals["density"] === "wall" ? "wall" : "standard", true),
      ),
  ),
  args: { clock: "Monday 10:15" },
  parameters: {
    effect: {
      presets: {
        Week: {
          ...emptyGrid,
          occurrences: demos,
          editableOccurrenceIds: demos.map(({ occurrence }) => calendarOccurrenceId(occurrence)),
        },
        "Busy day": { ...emptyGrid, view: "day", occurrences: dense },
        "Three days": multiDayGrid,
        "Fall back": foldGrid,
        "Spring forward": gapGrid,
        Empty: emptyGrid,
      },
      layer: ({ clock }) => clocks[clock],
      eventArgs: {
        PressedDay: ({ day }) => ({ selectedDay: day }),
        PressedSlot: ({ day, minutes }) => ({ selectedSlot: { day, minutes } }),
        PressedOccurrence: ({ day, calendarId, occurrenceId }) => ({
          selectedOccurrence: { day, calendarId, occurrenceId },
        }),
      },
    },
  },
  argTypes: {
    clock: {
      description: "The time the grid's Clock reports, for the now line.",
      control: { type: "inline-radio" },
      options: Object.keys(clocks),
    },
    occurrences: { table: { disable: true } },
    labels: { table: { disable: true } },
  },
};

export default meta;

/** A scrolling week or day of timed events, with all-day bars above. */
export const TimeGridView: StoryObj<Args> = { name: "Time grid" };
