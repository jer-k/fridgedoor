import { Story } from "@effect/ui/testing";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { EditorWriteError } from "../../src/tasks/editor-controls.ts";
import {
  DeleteTask,
  SaveTask,
  TaskEditorEvents,
  TaskEditorMessage,
  TaskEditorNoDeps,
} from "../../src/tasks/task-editor.ts";
import { customTask, taskEditorProps } from "./task-editor.cases.ts";

it.effect("uses the opened version and preserves custom schedules and notes on save", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(TaskEditorNoDeps, { ...taskEditorProps, task: customTask });
    const { id, version, ...details } = customTask;
    story
      .send(TaskEditorMessage.UpdatedTitle({ value: "  Replace filter  " }))
      .send(TaskEditorMessage.SubmittedTask())
      .expectExact(SaveTask)
      .check(({ pending }) =>
        expect(pending[0]?.command.args).toEqual({
          original: { id, version },
          details: { ...details, title: "Replace filter" },
        }),
      )
      .fail(SaveTask, EditorWriteError.Rejected({ reason: "Write failed." }));
  }),
);

it.effect("requires confirmation and deletes the opened version", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(TaskEditorNoDeps, { ...taskEditorProps, task: customTask });
    story
      .send(TaskEditorMessage.ConfirmedDelete())
      .expectNone()
      .send(TaskEditorMessage.RequestedOpenDeleteDialog())
      .send(TaskEditorMessage.ConfirmedDelete())
      .expectExact(DeleteTask)
      .check(({ pending }) =>
        expect(pending[0]?.command.args).toEqual({
          id: customTask.id,
          version: customTask.version,
        }),
      )
      .fail(DeleteTask, EditorWriteError.Rejected({ reason: "Write failed." }));
  }),
);

it.effect("keeps the draft and waits for a new version before retrying a conflict", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(TaskEditorNoDeps, { ...taskEditorProps, task: customTask });
    const remote = { ...customTask, version: "2", title: "Remote title", partsOfDay: [] };

    story
      .send(TaskEditorMessage.UpdatedTitle({ value: "My draft" }))
      .send(TaskEditorMessage.SubmittedTask())
      .expectExact(SaveTask)
      .fail(SaveTask, EditorWriteError.Conflict())
      .send(TaskEditorMessage.SubmittedTask())
      .expectNone()
      .props({ ...taskEditorProps, task: remote })
      .send(TaskEditorMessage.SubmittedTask())
      .expectExact(SaveTask)
      .check(({ pending }) =>
        expect(pending[0]?.command.args).toMatchObject({
          original: { id: remote.id, version: remote.version },
          details: {
            title: "My draft",
            schedule: customTask.schedule,
            partsOfDay: customTask.partsOfDay,
          },
        }),
      )
      .resolve(SaveTask, undefined)
      .emitted(TaskEditorEvents.RequestedClose());
  }),
);
