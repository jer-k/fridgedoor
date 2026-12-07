import { Agenda } from "@fridgedoor/calendar/ui";
import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { AgendaDemoCases } from "./agenda-demo.cases.ts";

const meta: Meta = {
  title: "Calendar/Agenda",
  component: componentStory(fromCase(AgendaDemoCases.home).component, {
    target: Agenda,
  }),
};

export default meta;

/** The home screen: today's agenda beside a photo carousel. */
export const HomeScreen: StoryObj = {};
