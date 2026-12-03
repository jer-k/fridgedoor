import { EditorWriteError } from "../../src/tasks/editor-controls.ts";
import { ListMembers, ListTaskOccurrences, ListTasks, ListTaskViews } from "#queries/task-board";
import { UtcValue } from "@fridgedoor/calendar/model";
import type { Member } from "@fridgedoor/domain/calendar";
import {
  OnceSchedule,
  type Task,
  type TaskOccurrence,
  type TaskView,
} from "@fridgedoor/domain/tasks";
import { Effect, Layer, Stream } from "effect";
import { BoardChanges } from "../../src/tasks/board-changes.ts";
import { RefreshBoard, SampleBoardClock, WriteCompletion } from "../../src/tasks/task-board.ts";

import { DeleteTask, SaveTask } from "../../src/tasks/task-editor.ts";
import { DeleteView, SaveView } from "../../src/tasks/task-view-editor.ts";

export const day = "2026-12-01";

export const initialTime = Date.parse(`${day}T10:00:00Z`);

export const boardProps = { live: false, timeZone: "UTC", initialTime };

export const household: ReadonlyArray<typeof Member.Type> = [
  { id: "ada", name: "Ada", colour: "#367951", version: "1" },
  { id: "max", name: "Max", colour: "#6961bd", version: "1" },
  { id: "sam", name: "Sam", colour: "#167586", version: "1" },
  { id: "rosa", name: "Rosa", colour: "#b45334", version: "1" },
];

export const personView: TaskView = {
  id: "by-person",
  name: "By person",
  layout: "columns",
  groupBy: "member",
  range: "today",
  sort: "manual",
  position: 0,
  version: "1",
  filter: {
    members: null,
    includeUnassigned: true,
    partsOfDay: null,
    showCompleted: true,
    showSkipped: true,
  },
};

export const routinesView: TaskView = {
  ...personView,
  id: "by-time-of-day",
  name: "By time of day",
  layout: "list",
  groupBy: "partOfDay",
  position: 1,
};

export const savedViews = [personView, routinesView];

export function exampleOccurrence(
  id: string,
  fields: Partial<TaskOccurrence> = {},
): TaskOccurrence {
  return {
    id,
    taskId: id,
    title: id,
    occurrenceKey: "once",
    partOfDay: null,
    due: null,
    dueInstant: null,
    day,
    completion: "any",
    assignees: [],
    slots: [{ memberId: null, status: "pending", at: null, completedBy: null }],
    ...fields,
  };
}

const each = (memberIds: ReadonlyArray<string>) => ({
  completion: "each" as const,
  assignees: memberIds,
  slots: memberIds.map((memberId) => ({
    memberId,
    status: "pending" as const,
    completedBy: null,
    at: null,
  })),
});

const setTable = exampleOccurrence("table", {
  title: "Set the table",
  icon: "🍽️",
  partOfDay: "evening",
  assignees: ["ada", "max", "sam"],
});

export const sharedDone = {
  ...setTable,
  slots: [{ memberId: null, status: "done" as const, completedBy: "max", at: null }],
};

export const chores = [
  exampleOccurrence("teeth", {
    title: "Brush teeth",
    icon: "🪥",
    partOfDay: "morning",
    ...each(["ada", "max"]),
  }),
  exampleOccurrence("bag", {
    title: "Pack school bag",
    icon: "🎒",
    partOfDay: "morning",
    ...each(["sam", "rosa"]),
  }),
  exampleOccurrence("plants", { title: "Water the plants", icon: "🪴", assignees: ["max", "sam"] }),
  exampleOccurrence("cat", {
    title: "Feed the cat",
    icon: "🐈",
    partOfDay: "afternoon",
    ...each(["rosa"]),
  }),
  exampleOccurrence("toy", {
    title: "Put toys away",
    icon: "🧸",
    partOfDay: "evening",
    ...each(["ada"]),
  }),
  setTable,
  exampleOccurrence("mail", { title: "Bring in the mail", icon: "📬" }),
  exampleOccurrence("bin", {
    title: "Take out recycling",
    icon: "♻️",
    due: UtcValue.make({ value: `${day}T17:30:00Z` }),
    dueInstant: `${day}T17:30:00Z`,
  }),
];

export function definitions(occurrences: ReadonlyArray<TaskOccurrence>): ReadonlyArray<Task> {
  return occurrences.map((item, position) => ({
    id: item.taskId,
    title: item.title,
    assignees: item.assignees,
    completion: item.completion,
    partsOfDay: item.partOfDay === null ? [] : [item.partOfDay],
    schedule: OnceSchedule.make({}),
    position,
    version: "1",
  }));
}

export const boardFake = (
  initial: ReadonlyArray<TaskOccurrence>,
  members: ReadonlyArray<typeof Member.Type> = household,
  views: ReadonlyArray<TaskView> = savedViews,
  changes: Stream.Stream<"ready" | "changed"> = Stream.never,
) =>
  Layer.unwrap(
    Effect.sync(() => {
      let occurrences = initial;

      return Layer.mergeAll(
        ListMembers.toLayer(() => Effect.succeed(members)),
        ListTaskViews.toLayer(() => Effect.succeed(views)),
        ListTasks.toLayer(() => Effect.succeed(definitions(initial))),
        ListTaskOccurrences.toLayer(() => Effect.sync(() => occurrences)),
        SaveTask.toLayer(() =>
          Effect.fail(EditorWriteError.Rejected({ reason: "Couldn’t save this task." })),
        ),
        DeleteTask.toLayer(() =>
          Effect.fail(EditorWriteError.Rejected({ reason: "Couldn’t delete this task." })),
        ),
        SaveView.toLayer(() =>
          Effect.fail(EditorWriteError.Rejected({ reason: "Couldn’t save this view." })),
        ),
        DeleteView.toLayer(() =>
          Effect.fail(EditorWriteError.Rejected({ reason: "Couldn’t delete this view." })),
        ),
        RefreshBoard.layer,
        SampleBoardClock.layer,
        Layer.succeed(BoardChanges, changes),
        WriteCompletion.toLayer(({ target, slotMemberId, patchStatus }) =>
          Effect.sync(() => {
            occurrences = occurrences.map((item) =>
              item.taskId === target.taskId &&
              item.partOfDay === target.partOfDay &&
              item.occurrenceKey === target.occurrenceKey
                ? {
                    ...item,
                    slots: item.slots.map((slot) =>
                      slot.memberId === slotMemberId
                        ? {
                            ...slot,
                            status: patchStatus,
                            completedBy: patchStatus === "done" ? (target.memberId ?? null) : null,
                          }
                        : slot,
                    ),
                  }
                : item,
            );
          }),
        ),
      );
    }),
  );
