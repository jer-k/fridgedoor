import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import type { Component } from "effect/ui";
import { AppAgendaCases, type AppAgendaExample } from "./agenda.cases.ts";

type Args = Component.Props<typeof AppAgendaExample>;

const today = fromCase(AppAgendaCases.today);

const meta: Meta<Args> = {
  title: "App/Agenda",
  component: componentStory(today.component),
  args: today.args,
  argTypes: {
    schedule: { control: "inline-radio", options: ["today", "two-days", "empty"] },
    renderOwner: { control: "boolean" },
  },
};

export default meta;

/** Household plans with selection controlled by the parent. */
export const HouseholdAgenda: StoryObj<Args> = { name: "Household agenda" };
