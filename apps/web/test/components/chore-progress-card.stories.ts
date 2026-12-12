import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import type { Component } from "effect/ui";
import { ChoreProgressCardCases } from "./chore-progress-card.cases.ts";

const mixed = fromCase(ChoreProgressCardCases.mixed);

const saving = fromCase(ChoreProgressCardCases.saving);

const empty = fromCase(ChoreProgressCardCases.empty);

type Args = Component.Props<typeof mixed.component>;

const meta: Meta<Args> = {
  title: "App/Chore progress card",
  component: componentStory(mixed.component),
  args: mixed.args,
  parameters: {
    effect: {
      key: ({ sample, density }) => JSON.stringify([sample, density]),
      presets: {
        "Mixed chores": mixed.args,
        "Wall · unfinished first": fromCase(ChoreProgressCardCases.wall).args,
        "Saving a chore": saving.args,
        Empty: empty.args,
      },
    },
  },
  argTypes: {
    sample: {
      name: "Chores",
      control: { type: "inline-radio" },
      options: ["mixed", "saving", "empty"],
    },
    density: { table: { disable: true } },
  },
};

export default meta;

/** Today's progress across shared chores and individual assignments. */
export const HouseholdChores: StoryObj<Args> = {};
