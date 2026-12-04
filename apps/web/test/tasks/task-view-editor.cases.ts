import { EditorWriteError } from "../../src/tasks/editor-controls.ts";
import { Case } from "@effect/ui/testing";
import { Effect, Layer } from "effect";
import { DeleteView, SaveView, TaskViewEditorNoDeps } from "../../src/tasks/task-view-editor.ts";
import { household, routinesView } from "./board-fixtures.ts";

export const viewEditorProps = { view: null, members: household, position: 2 };

export const viewEditorLayer = Layer.merge(
  SaveView.toLayer(() =>
    Effect.fail(EditorWriteError.Rejected({ reason: "Couldn’t save this view." })),
  ),
  DeleteView.toLayer(() =>
    Effect.fail(EditorWriteError.Rejected({ reason: "Couldn’t delete this view." })),
  ),
);

export const TaskViewEditorCases = Case.make(TaskViewEditorNoDeps, {
  "add-view": { props: viewEditorProps, layer: viewEditorLayer },
  "edit-view": { props: { ...viewEditorProps, view: routinesView }, layer: viewEditorLayer },
});
