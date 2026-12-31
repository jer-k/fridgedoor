import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { TaskStreakCases } from "./task-streaks.cases.ts";

const example = fromCase(TaskStreakCases.defaults);

const household = fromCase(TaskStreakCases.household);

const unavailable = fromCase(TaskStreakCases.unavailable);

type Args = typeof example.args & { readonly reading: "Available" | "Unavailable" };

const meta: Meta<Args> = {
  title: "Tasks/Chore streaks",
  component: componentStory(example.component),
  args: { ...example.args, reading: "Available" },
  parameters: {
    effect: {
      presets: {
        Personal: { target: example.args.target, reading: "Available" },
        Household: { target: household.args.target, reading: "Available" },
        Unavailable: { target: example.args.target, reading: "Unavailable" },
      },
      layer: ({ reading }) => (reading === "Unavailable" ? unavailable.layer : example.layer),
      key: ({ reading }) => reading,
    },
  },
  argTypes: {
    target: { control: false },
    day: { control: false },
    timeZone: { control: false },
    reading: { control: false },
    density: { control: "inline-radio", options: [undefined, "wall"] },
  },
};

export default meta;

export const ChoreStreaks: StoryObj<Args> = {};
