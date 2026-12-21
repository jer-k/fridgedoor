import type { Component } from "effect/ui";
import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { TaskBoardNoDeps } from "../../src/tasks/task-board.ts";
import { boardProps, longNamedView, personView, routinesView } from "./board-fixtures.ts";
import { TaskBoardCases, TaskTabsCase } from "./task-board.cases.ts";

const boards = {
  Chores: fromCase(TaskBoardCases["by-person"]).layer,
  "Task tabs": fromCase(TaskTabsCase).layer,
  Editable: fromCase(TaskBoardCases.editable).layer,
  "Save conflict": fromCase(TaskBoardCases["recovering-conflict"]).layer,
  "All done": fromCase(TaskBoardCases["all-done"]).layer,
  "Shared chore done": fromCase(TaskBoardCases["shared-done"]).layer,
  "Late and missed": fromCase(TaskBoardCases["late-and-missed"]).layer,
  "Compact cards": fromCase(TaskBoardCases["compact-cards"]).layer,
  "Partly done": fromCase(TaskBoardCases.wall).layer,
  "Empty household": fromCase(TaskBoardCases["empty-household"]).layer,
};

type Args = Component.Props<typeof TaskBoardNoDeps> & { readonly board: keyof typeof boards };

const preset = (args: Partial<Args>): Partial<Args> => ({ board: "Chores", live: false, ...args });

const meta: Meta<Args> = {
  title: "Tasks/Task board",
  component: componentStory(TaskBoardNoDeps),
  args: boardProps,
  parameters: {
    effect: {
      presets: {
        "By person": preset({}),
        "Task tabs": preset({ board: "Task tabs", viewId: longNamedView.id }),
        "By time of day": preset({ viewId: routinesView.id }),
        "Late and missed": preset({ board: "Late and missed", viewId: routinesView.id }),
        "Compact cards": preset({ board: "Compact cards", viewId: routinesView.id }),
        "All done": preset({ board: "All done" }),
        "Shared chore done": preset({ board: "Shared chore done" }),
        Editable: preset({ board: "Editable" }),
        "Recovering a conflict": preset({ board: "Save conflict", live: true }),
        "Wall display": preset({ board: "Partly done", density: "wall" }),
        "Error toast": preset({ initialError: "unavailable" }),
        "Empty household": preset({ board: "Empty household" }),
      },
      layer: ({ board }) => boards[board],
      key: ({ live, initialError }) => `${live}/${initialError}`,
      eventArgs: { RequestedView: ({ viewId }) => ({ viewId }) },
    },
  },
  argTypes: {
    board: {
      description: "The chores and views the fake API serves.",
      control: { type: "select" },
      options: Object.keys(boards),
    },
    viewId: {
      control: { type: "inline-radio" },
      options: [personView.id, routinesView.id, longNamedView.id],
    },
  },
};

export default meta;

/** Today's chores and routines for a household, in saved views. */
export const TaskBoard: StoryObj<Args> = { name: "Task board" };
