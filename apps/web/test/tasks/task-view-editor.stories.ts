import { componentStory, type Meta, type StoryObj } from "@fridgedoor/storybook-effect-ui";
import { TaskViewEditorNoDeps } from "../../src/tasks/task-view-editor.ts";
import { routinesView } from "./board-fixtures.ts";
import { viewEditorLayer, viewEditorProps } from "./task-view-editor.cases.ts";

const meta: Meta = {
  title: "Tasks/Task view editor",
  globals: { theme: "light" },
  component: componentStory(TaskViewEditorNoDeps),
  parameters: {
    effect: {
      presets: {
        "New view": viewEditorProps,
        "Edit view": { ...viewEditorProps, view: routinesView },
      },
      layer: viewEditorLayer,
      key: ({ preset }) => preset,
    },
  },
  argTypes: {
    view: { table: { disable: true } },
    members: { table: { disable: true } },
  },
};

export default meta;

/** The dialog that adds or edits a saved board view. */
export const TaskViewEditor: StoryObj = { name: "Task view editor" };
