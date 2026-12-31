import { EditorWriteError } from "#tasks/components/editor-controls";
import { ListMembers } from "#members/queries/list-members";
import { GetTaskRoutine } from "#tasks/queries/get-task-routine";
import { ListTaskOccurrences } from "#tasks/queries/list-task-occurrences";
import { ListTasks } from "#tasks/queries/list-tasks";
import { ListTaskViews } from "#tasks/queries/list-task-views";
import { UtcValue } from "@fridgedoor/calendar/model";
import type { Member } from "@fridgedoor/domain/members";
import {
  OnceSchedule,
  type Task,
  type TaskOccurrence,
  type TaskView,
  type VersionedTaskOccurrence,
} from "@fridgedoor/domain/tasks";
import { Deferred, Effect, Layer, Stream, Struct } from "effect";
import { HouseholdChanges } from "#household-changes/services/household-changes";
import { projectMove } from "#domain/tasks/board-order";
import {
  RefreshBoard,
  SampleBoardClock,
  WriteCompletion,
  WriteTaskOrder,
} from "#tasks/components/task-board";

import {
  RefreshRoutine,
  TaskRoutineMessage,
  WriteRoutineStep,
} from "#tasks/components/task-routine";
import { DeleteTask, SaveTask } from "#tasks/components/task-editor";
import { DeleteView, SaveView } from "#tasks/components/task-view-editor";
import {
  progressAccount,
  rewardsProgressReads,
} from "../../rewards/components/rewards-progress.cases.ts";
import { streakReads, streakSnapshot } from "./task-streaks.cases.ts";

export const day = "2026-12-01";

export const initialTime = Date.parse(`${day}T10:00:00Z`);

export const boardProps = { live: false, timeZone: "UTC", initialTime };

export const household: ReadonlyArray<typeof Member.Type> = [
  { id: "ada", name: "Ada", colour: "#367951", version: "1" },
  { id: "max", name: "Max", colour: "#6961bd", version: "1" },
  { id: "sam", name: "Sam", colour: "#167586", version: "1" },
  { id: "rosa", name: "Rosa", colour: "#b45334", version: "1" },
];

export const boardRewards = rewardsProgressReads(({ memberId }) =>
  Effect.succeed(
    memberId === progressAccount.memberId
      ? progressAccount
      : {
          ...progressAccount,
          memberId,
          memberName: household.find(({ id }) => id === memberId)?.name ?? memberId,
          memberIncarnation: memberId,
          goal: null,
        },
  ),
);

export const personView: TaskView = {
  id: "by-person",
  name: "By person",
  layout: "columns",
  groupBy: "member",
  range: "today",
  sort: "manual",
  settled: false,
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

export const longNamedView: TaskView = {
  ...routinesView,
  id: "school-and-weekend",
  name: "School mornings and weekend household jobs",
  position: 2,
};

export function exampleOccurrence(
  id: string,
  fields: Partial<TaskOccurrence> = {},
): VersionedTaskOccurrence {
  return withTaskRevisions({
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
  });
}

export function withTaskRevisions(item: TaskOccurrence): VersionedTaskOccurrence {
  return {
    ...item,
    taskVersion: `task-${item.taskId}`,
    slots: item.slots.map((slot) => ({
      ...slot,
      slotVersion: JSON.stringify([item.id, slot.memberId, slot.status]),
    })),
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
    ...Struct.pick(item, ["title", "icon", "notes"]),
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
  writes?: "editable" | "conflict",
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      let occurrences = initial;
      let tasks = definitions(initial);
      let currentViews = views;
      const rejected = yield* Deferred.make<void>();

      const remoteEdit = Stream.fromEffect(
        Deferred.await(rejected).pipe(
          Effect.andThen(Effect.sleep("1 second")),
          Effect.andThen(
            Effect.sync(() => {
              tasks = tasks.map((task) =>
                task.id === "mail" ? { ...task, title: "Check the mailbox", version: "2" } : task,
              );
              occurrences = occurrences.map((item) =>
                item.taskId === "mail" ? { ...item, title: "Check the mailbox" } : item,
              );
            }),
          ),
          Effect.as("changed" as const),
        ),
      );

      const reject = (reason: string) => Effect.fail(EditorWriteError.Rejected({ reason }));

      return Layer.mergeAll(
        boardRewards,
        streakReads((query) => Effect.succeed(streakSnapshot(query, members))),
        ListMembers.toLayer(() => Effect.succeed(members)),
        ListTaskViews.toLayer(() => Effect.sync(() => currentViews)),
        ListTasks.toLayer(() => Effect.sync(() => tasks)),
        ListTaskOccurrences.toLayer(() => Effect.sync(() => occurrences.map(withTaskRevisions))),
        GetTaskRoutine.toLayer((query) =>
          Effect.succeed({
            ...query,
            steps: [],
            current: null,
            next: null,
            progress: { finished: 0, total: 0 },
          }),
        ),
        RefreshRoutine.layer,
        WriteRoutineStep.toLayer(({ memberId, day, timeZone }) =>
          Effect.succeed(
            TaskRoutineMessage.FinishedWrite({ memberId, day, timeZone, issue: "unavailable" }),
          ),
        ),
        SaveTask.toLayer(({ original, details }) => {
          if (writes === undefined) return reject("Couldn’t save this task.");

          if (writes === "conflict" && original?.id === "mail" && original.version === "1") {
            return Deferred.succeed(rejected, undefined).pipe(
              Effect.andThen(Effect.fail(EditorWriteError.Conflict())),
            );
          }

          return Effect.sync(() => {
            const id = original?.id ?? `created-task-${details.position}`;
            const task = { ...details, id, version: "3" };
            tasks = [...tasks.filter((item) => item.id !== id), task];

            const occurrenceDetails = Struct.pick(details, [
              "title",
              "notes",
              "icon",
              "completion",
              "assignees",
            ]);

            const { completion, assignees } = occurrenceDetails;
            const memberIds = completion === "each" && assignees.length > 0 ? assignees : [null];

            const updateOccurrence = (item: TaskOccurrence): TaskOccurrence => ({
              ...Struct.omit(item, ["icon", "notes"]),
              ...occurrenceDetails,
              slots: memberIds.map(
                (memberId) =>
                  (completion === item.completion
                    ? item.slots.find((slot) => slot.memberId === memberId)
                    : undefined) ?? { memberId, status: "pending", at: null, completedBy: null },
              ),
            });

            occurrences = occurrences.some((item) => item.taskId === id)
              ? occurrences.map((item) => (item.taskId === id ? updateOccurrence(item) : item))
              : [
                  ...occurrences,
                  updateOccurrence(
                    exampleOccurrence(id, { partOfDay: details.partsOfDay[0] ?? null }),
                  ),
                ];
          });
        }),
        DeleteTask.toLayer(({ id }) =>
          writes === undefined
            ? reject("Couldn’t delete this task.")
            : Effect.sync(() => {
                tasks = tasks.filter((task) => task.id !== id);
                occurrences = occurrences.filter((item) => item.taskId !== id);
              }),
        ),
        SaveView.toLayer(({ original, details }) =>
          writes === undefined
            ? reject("Couldn’t save this view.")
            : Effect.sync(() => {
                const id = original?.id ?? `created-view-${details.position}`;
                const view = { ...details, id, version: "1" };
                currentViews = [...currentViews.filter((item) => item.id !== id), view];

                return view;
              }),
        ),
        DeleteView.toLayer(({ id }) =>
          writes === undefined
            ? reject("Couldn’t delete this view.")
            : Effect.sync(() => {
                currentViews = currentViews.filter((view) => view.id !== id);
              }),
        ),
        WriteTaskOrder.toLayer(({ entries }) =>
          Effect.sync(() => {
            for (const { id, version: _, ...patch } of entries) {
              const task = tasks.find((item) => item.id === id);

              if (task === undefined) continue;
              occurrences = projectMove(occurrences, task, patch, initialTime, "UTC");
              tasks = tasks.map((item) =>
                item.id === id ? { ...task, ...patch, version: crypto.randomUUID() } : item,
              );
            }
          }).pipe(Effect.delay("1 second")),
        ),
        RefreshBoard.layer,
        SampleBoardClock.layer,
        Layer.succeed(HouseholdChanges, writes === "conflict" ? remoteEdit : changes),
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
          }).pipe(Effect.delay(writes === "editable" ? "1 second" : 0)),
        ),
      );
    }),
  );
