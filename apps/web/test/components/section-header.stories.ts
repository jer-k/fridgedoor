import type { Component } from "effect/ui";
import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { SectionHeaderCases, type SectionHeaderExample } from "./section-header.cases.ts";

type Args = Component.Props<typeof SectionHeaderExample>;

const chores = fromCase(SectionHeaderCases.chores);

const meta: Meta<Args> = {
  title: "App/Section header",
  component: componentStory(chores.component),
  args: chores.args,
  argTypes: {
    title: { control: "text" },
    secondary: { control: "text" },
    level: { control: "select", options: [1, 2, 3, 4, 5, 6] },
    showAction: { control: "boolean" },
    direction: { control: "inline-radio", options: ["ltr", "rtl"] },
    density: { table: { disable: true } },
  },
  parameters: {
    effect: {
      presets: {
        Chores: chores.args,
        "Long heading": fromCase(SectionHeaderCases["long-heading"]).args,
        "Right to left": fromCase(SectionHeaderCases.rtl).args,
        "Heading only": { ...fromCase(SectionHeaderCases["title-only"]).args, secondary: "" },
      },
    },
  },
};

export default meta;

/** A chore list heading with a count and a control supplied by the list. */
export const ChoreList: StoryObj<Args> = {};
