import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { EventCardCases } from "./event-card.cases.ts";

const { component, args } = fromCase(EventCardCases.timed);

const meta: Meta<typeof args> = {
  title: "App/Event card",
  component: componentStory(component),
  args,
  argTypes: {
    occurrence: { table: { disable: true } },
    timeZone: {
      name: "Display time zone",
      control: "select",
      options: ["America/Los_Angeles", "Europe/Paris", "Asia/Tokyo", "UTC"],
    },
    locale: { control: "select", options: ["en-US", "en-GB", "fr-FR", "ar"] },
    owner: { control: "object" },
    direction: { control: "inline-radio", options: ["ltr", "rtl"] },
    density: { table: { disable: true } },
  },
  parameters: {
    effect: {
      presets: {
        Timed: args,
        "All-day range": fromCase(EventCardCases["all-day"]).args,
        Overnight: fromCase(EventCardCases.overnight).args,
        "Clock change": fromCase(EventCardCases["clock-change"]).args,
        "Right to left": fromCase(EventCardCases.rtl).args,
      },
    },
  },
};

export default meta;

/** The details of a selected household event. */
export const EventDetails: StoryObj<typeof args> = {};
