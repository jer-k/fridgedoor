import {
  type TaskCompletion,
  TaskCompletionGuard,
  type TaskCompletionTarget,
  type VersionedTaskOccurrence,
} from "@fridgedoor/domain/tasks";
import { Effect, Predicate, Schema, Struct } from "effect";
import { SecureRandom } from "effect/crypto";
import type { TasksApi } from "../services/api.ts";

export const CompletionWriteError = Schema.Literals([
  "conflict",
  "time-zone-changed",
  "unavailable",
]);

export const TaskCompletionObservation = TaskCompletionGuard.mapFields(
  Struct.omit(["operationId"]),
);

export function observeTaskCompletion(
  occurrence: VersionedTaskOccurrence | undefined,
  slotMemberId: string | null,
  actorVersion: string | null | undefined,
): typeof TaskCompletionObservation.Type | undefined {
  const slot = occurrence?.slots.find(({ memberId }) => memberId === slotMemberId);

  if (occurrence === undefined || slot === undefined || actorVersion === undefined)
    return undefined;

  return { taskVersion: occurrence.taskVersion, slotVersion: slot.slotVersion, actorVersion };
}

/** Generate the operation ID once when constructing a conditional write, including on HTTP LAN installs. */
export function taskCompletionGuard(
  observed: typeof TaskCompletionObservation.Type,
): TaskCompletionGuard {
  return { ...observed, operationId: SecureRandom.uuidV4Unsafe() };
}

export function writeTaskCompletion(
  api: TasksApi["Service"],
  {
    target,
    status,
    timeZone,
    expectedPersonalSlot,
    guard,
  }: {
    readonly target: TaskCompletionTarget;
    readonly status: TaskCompletion["status"] | "undo";
    readonly timeZone: string;
    readonly expectedPersonalSlot?: string;
    readonly guard?: TaskCompletionGuard;
  },
) {
  const { partOfDay, memberId, taskId, occurrenceKey } = target;

  const query = Object.assign(
    { timeZone },
    expectedPersonalSlot === undefined ? undefined : { expectedPersonalSlot },
    guard === undefined ? undefined : { guard },
  );

  const undoQuery = Object.assign(
    { ...query, taskId, occurrenceKey },
    partOfDay === null ? undefined : { partOfDay },
    memberId == null ? undefined : { memberId },
  );

  const write =
    status === "undo"
      ? api.tasks.undo({ query: undoQuery })
      : api.tasks.complete({ query, payload: { ...target, status } });

  return write.pipe(
    Effect.asVoid,
    Effect.mapError((error): typeof CompletionWriteError.Type => {
      if (Predicate.isTagged(error, "HouseholdTimeZoneMismatch")) return "time-zone-changed";

      return Predicate.isTagged(error, "Conflict") ? "conflict" : "unavailable";
    }),
  );
}
