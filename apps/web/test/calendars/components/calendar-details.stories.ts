import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { CalendarDetailsCases } from "./calendar-details.cases.ts";

const { component, args } = fromCase(CalendarDetailsCases.gallery);

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta<typeof args> = {
  title: "App/Components/Calendar Details",
  component: componentStory(component),
  args,
  parameters: {
    controls: { include: ["preset", "triggerLabel", "title"] },
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: args,
        "Timed event": fromCase(CalendarDetailsCases.timed).args,
        "Editable event": fromCase(CalendarDetailsCases.editable).args,
        "All-day event": fromCase(CalendarDetailsCases["all-day"]).args,
        "Long content": fromCase(CalendarDetailsCases.long).args,
        "Populated day": fromCase(CalendarDetailsCases.populated).args,
        "Day summary": fromCase(CalendarDetailsCases.summary).args,
        "Empty day": fromCase(CalendarDetailsCases.empty).args,
        "Travel time": fromCase(CalendarDetailsCases.travel).args,
      },
    },
  },
  argTypes: {
    scenario: { table: { disable: true } },
    triggerLabel: { name: "Trigger label", control: "text", if: example },
    title: { name: "Event title or schedule date", control: "text", if: example },
  },
};

export default meta;

export const CalendarDetails: StoryObj<typeof args> = {};
