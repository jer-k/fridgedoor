import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import type { Component } from "effect/ui";
import { PeopleScheduleCases } from "./people-view.cases.ts";

const household = fromCase(PeopleScheduleCases.household);

type Args = Component.Props<typeof household.component>;

const meta: Meta<Args> = {
  title: "App/Calendar/People schedule",
  component: componentStory(household.component),
  args: household.args,
  parameters: {
    effect: {
      presets: {
        Everyone: household.args,
        "With chores": fromCase(PeopleScheduleCases.chores).args,
        "One person": fromCase(PeopleScheduleCases.selected).args,
        "Free day": fromCase(PeopleScheduleCases.empty).args,
      },
    },
  },
};

export default meta;

/** Browse one day by household member and open appointment details. */
export const DailySchedule: StoryObj<Args> = {};
