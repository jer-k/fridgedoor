import { Story } from "effect/ui/testing";
import { expect, it } from "@effect/vitest";
import { DateValue } from "@fridgedoor/calendar/model";
import { RepeatingSchedule, type Task } from "@fridgedoor/domain/tasks";
import { Effect } from "effect";
import { EditorWriteError } from "../../src/tasks/editor-controls.ts";
import {
  DeleteTask,
  SaveTask,
  TaskEditorEvents,
  TaskEditorMessage,
  TaskEditorNoDeps,
} from "../../src/tasks/task-editor.ts";
import { day } from "./board-fixtures.ts";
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

const chore: Task = {
  ...customTask,
  schedule: RepeatingSchedule.make({
    start: DateValue.make({ value: day }),
    rrule: { freq: "WEEKLY", byDay: [{ day: "TU" }, { day: "FR" }] },
  }),
};

it.effect("closes without asking when the draft is as it opened", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(TaskEditorNoDeps, { ...taskEditorProps, task: chore });

    story
      .send(TaskEditorMessage.UpdatedTitle({ value: "Other" }))
      .send(TaskEditorMessage.UpdatedTitle({ value: chore.title }))
      .send(TaskEditorMessage.PickedAssignees({ assignees: ["max"] }))
      .send(TaskEditorMessage.PickedAssignees({ assignees: ["max", "ada"] }))
      .send(TaskEditorMessage.PickedPartsOfDay({ parts: ["evening", "morning"] }))
      .send(TaskEditorMessage.PickedPartsOfDay({ parts: ["morning"] }))
      .send(TaskEditorMessage.PickedWeekdays({ days: ["FR", "TU"] }))
      .send(TaskEditorMessage.RequestedOpenDeleteDialog())
      .send(TaskEditorMessage.RequestedCloseDeleteDialog())
      .send(TaskEditorMessage.RequestedCloseDrawer())
      .check(({ model }) => expect(model.asking).toBe(false))
      .emitted(TaskEditorEvents.RequestedClose());
  }),
);

it.effect("asks before closing once anything a person can change differs", () =>
  Effect.gen(function* () {
    const changes = [
      TaskEditorMessage.UpdatedTitle({ value: `${chore.title} ` }),
      TaskEditorMessage.PickedIcon({ icon: "🌱" }),
      TaskEditorMessage.PickedAssignees({ assignees: ["ada"] }),
      TaskEditorMessage.PickedCompletion({ value: "each" }),
      TaskEditorMessage.PickedPreset({ preset: "daily" }),
      TaskEditorMessage.UpdatedScheduleField({ name: "date", value: "2027-01-02" }),
      TaskEditorMessage.PickedTiming({ timing: "anytime" }),
      TaskEditorMessage.PickedWeekdays({ days: ["MO"] }),
      TaskEditorMessage.PickedPartsOfDay({ parts: ["evening"] }),
      TaskEditorMessage.ClickedChangeSchedule(),
    ];

    for (const change of changes) {
      const story = yield* Story.make(TaskEditorNoDeps, { ...taskEditorProps, task: chore });

      story
        .send(change)
        .send(TaskEditorMessage.RequestedCloseDrawer())
        .check(({ model }) => expect(model.asking, change._tag).toBe(true))
        .send(TaskEditorMessage.ClickedKeepEditing())
        .check(({ model }) => expect(model.asking).toBe(false))
        .send(TaskEditorMessage.RequestedCloseDrawer())
        .send(TaskEditorMessage.ClickedDiscard())
        .emitted(TaskEditorEvents.RequestedClose());
    }
  }),
);

it.effect("never asks on Cancel, or once the task was deleted elsewhere", () =>
  Effect.gen(function* () {
    const cancelled = yield* Story.make(TaskEditorNoDeps, taskEditorProps);

    cancelled
      .send(TaskEditorMessage.UpdatedTitle({ value: "Draft" }))
      .send(TaskEditorMessage.ClickedCancel())
      .check(({ model }) => expect(model.asking).toBe(false))
      .emitted(TaskEditorEvents.RequestedClose());

    const deleted = yield* Story.make(TaskEditorNoDeps, { ...taskEditorProps, task: chore });

    deleted
      .send(TaskEditorMessage.UpdatedTitle({ value: "Draft" }))
      .props({ ...taskEditorProps, task: "deleted" })
      .send(TaskEditorMessage.RequestedCloseDrawer())
      .check(({ model }) => expect(model.asking).toBe(false))
      .emitted(TaskEditorEvents.RequestedClose());
  }),
);
