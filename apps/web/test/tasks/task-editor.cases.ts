import { EditorWriteError } from "../../src/tasks/editor-controls.ts";
import { Case } from "@effect/ui/testing";
import { DateValue } from "@fridgedoor/calendar/model";
import { RepeatingSchedule, type Task } from "@fridgedoor/domain/tasks";
import { Effect, Layer } from "effect";
import { DeleteTask, SaveTask, TaskEditorNoDeps } from "../../src/tasks/task-editor.ts";
import { day, household } from "./board-fixtures.ts";

export const taskEditorProps = {
  task: null,
  members: household,
  today: day,
  timeZone: "UTC",
  position: 5,
};

export const customTask: Task = {
  id: "filter",
  version: "1",
  assignees: ["ada", "max"],
  completion: "any",
  position: 1,
  partsOfDay: ["morning"],
  title: "Replace the water filter",
  notes: "Filter cartridges are in the utility closet.",
  schedule: RepeatingSchedule.make({
    start: DateValue.make({ value: day }),
    rrule: { freq: "MONTHLY", interval: 2 },
  }),
};

export const taskEditorLayer = Layer.merge(
  SaveTask.toLayer(() =>
    Effect.fail(EditorWriteError.Rejected({ reason: "Couldn’t save this task." })),
  ),
  DeleteTask.toLayer(() =>
    Effect.fail(EditorWriteError.Rejected({ reason: "Couldn’t delete this task." })),
  ),
);

export const TaskEditorCases = Case.make(TaskEditorNoDeps, {
  "add-task": { props: taskEditorProps, layer: taskEditorLayer },
  "custom-schedule": { props: { ...taskEditorProps, task: customTask }, layer: taskEditorLayer },
  conflict: {
    props: { ...taskEditorProps, task: customTask },
    layer: Layer.merge(
      SaveTask.toLayer(() => Effect.fail(EditorWriteError.Conflict())),
      DeleteTask.toLayer(() => Effect.fail(EditorWriteError.Conflict())),
    ),
  },
});
