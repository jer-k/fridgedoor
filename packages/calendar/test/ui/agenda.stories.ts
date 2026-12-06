import { headlessStory, type Meta, type StoryObj } from "@fridgedoor/storybook-effect-ui";
import { Agenda, type AgendaProps } from "../../src/ui/agenda.ts";
import {
  AgendaMarkup,
  birthday,
  dense,
  dstDay,
  exampleProps,
  multiDay,
  visit,
} from "./agenda.cases.ts";

const meta: Meta<AgendaProps> = {
  title: "Calendar/Agenda",
  component: headlessStory(Agenda, (h, agenda, { globals }) =>
    AgendaMarkup(h, agenda, globals["density"] === "wall" ? "wall" : "standard"),
  ),
  parameters: {
    effect: {
      presets: {
        "Multi-day": multiDay,
        "Busy day": dense,
        "All-day only": exampleProps(visit, birthday),
        "DST transition": dstDay,
        Empty: exampleProps(),
      },
      eventArgs: {
        PressedDay: ({ day }) => ({ selectedDay: day }),
        PressedOccurrence: ({ day, occurrenceId }, { occurrences }) => {
          const calendarId = occurrences.find(({ occurrence }) => occurrence.id === occurrenceId)
            ?.occurrence.event.calendarId;

          return calendarId === undefined
            ? {}
            : { selectedOccurrence: { day, occurrenceId, calendarId } };
        },
      },
    },
  },
  argTypes: {
    occurrences: { table: { disable: true } },
    labels: { table: { disable: true } },
  },
};

export default meta;

/** Days of appointments, grouped by local date, with selectable days and events. */
export const AgendaList: StoryObj<AgendaProps> = { name: "Agenda" };
