import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { UpNextCardCases } from "./up-next-card.cases.ts";

const fixture = fromCase(UpNextCardCases.upcoming);

type Args = typeof fixture.args;

const meta: Meta<Args> = {
  title: "App/Up next card",
  component: componentStory(fixture.component),
  args: fixture.args,
  globals: { theme: "light", density: "wall" },
  argTypes: {
    event: {
      control: "select",
      options: ["appointment", "long-title", "overnight", "fall-back", "instant"],
    },
    minutesFromStart: {
      description: "The parent clock in minutes before or after the event begins.",
      control: { type: "range", min: -120, max: 120, step: 0.5 },
    },
    showOwner: { control: "boolean" },
    locale: { control: "select", options: ["en-US", "en-GB", "fr-FR"] },
    timeZone: { control: "select", options: ["America/Los_Angeles", "UTC", "Europe/Paris"] },
  },
};

export default meta;

/** The selected event as the Today clock approaches and passes its start. */
export const UpNext: StoryObj<Args> = { name: "Up next card" };
