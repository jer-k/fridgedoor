import type { Component } from "effect/ui";
import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { TaskEditorNoDeps } from "../../src/tasks/task-editor.ts";
import {
  customTask,
  TaskEditorCases,
  taskEditorLayer,
  taskEditorProps,
} from "./task-editor.cases.ts";

const saves = { Rejected: taskEditorLayer, Conflict: fromCase(TaskEditorCases.conflict).layer };

type Args = Component.Props<typeof TaskEditorNoDeps> & { readonly saves: keyof typeof saves };

const meta: Meta<Args> = {
  title: "Tasks/Task editor",
  globals: { theme: "light" },
  component: componentStory(TaskEditorNoDeps),
  parameters: {
    effect: {
      presets: {
        "New task": { ...taskEditorProps, saves: "Rejected" },
        "Custom schedule": { ...taskEditorProps, task: customTask, saves: "Rejected" },
        "Save conflict": { ...taskEditorProps, task: customTask, saves: "Conflict" },
      },
      layer: ({ saves: outcome }) => saves[outcome],
      key: ({ preset }) => preset,
    },
  },
  argTypes: {
    saves: {
      description: "How the fake API answers a save or delete.",
      control: { type: "inline-radio" },
      options: Object.keys(saves),
    },
    task: { table: { disable: true } },
    members: { table: { disable: true } },
  },
};

export default meta;

/** The dialog that adds or edits a task and its schedule. */
export const TaskEditor: StoryObj<Args> = { name: "Task editor" };
