import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { TaskBoardNoDeps } from "../../src/tasks/task-board.ts";
import { AppShellCases } from "./app-shell.cases.ts";

const households = {
  Chores: fromCase(AppShellCases.board).layer,
  "Empty household": fromCase(AppShellCases["first-run"]).layer,
};

type Args = {
  readonly density?: "wall";
  readonly error?: "unavailable";
  readonly household: keyof typeof households;
};

const meta: Meta<Args> = {
  title: "App/App shell",
  globals: { theme: "light" },
  component: componentStory(fromCase(AppShellCases.board).component, { target: TaskBoardNoDeps }),
  args: { household: "Chores" },
  parameters: {
    effect: {
      layer: ({ household }) => households[household],
      key: ({ error }) => error,
    },
  },
  argTypes: {
    household: {
      description: "The household data the fake API serves.",
      control: { type: "inline-radio" },
      options: Object.keys(households),
    },
  },
};

export default meta;

/** The navigation and main area around the task board. */
export const AppShell: StoryObj<Args> = { name: "App shell" };
