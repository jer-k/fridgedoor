import type { TaskCompletion, TaskCompletionTarget } from "@fridgedoor/domain/tasks";
import { Effect, Predicate, Schema } from "effect";
import type { Api } from "../services/api.ts";

export const CompletionWriteError = Schema.Literals(["conflict", "unavailable"]);

export function writeTaskCompletion(
  api: Api["Service"],
  {
    target,
    status,
    timeZone,
    expectedPersonalSlot,
  }: {
    readonly target: TaskCompletionTarget;
    readonly status: TaskCompletion["status"] | "undo";
    readonly timeZone: string;
    readonly expectedPersonalSlot?: string;
  },
) {
  const { partOfDay, memberId, taskId, occurrenceKey } = target;

  const query =
    expectedPersonalSlot === undefined ? { timeZone } : { timeZone, expectedPersonalSlot };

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
    Effect.mapError((error) =>
      Predicate.isTagged("Conflict")(error) ? ("conflict" as const) : ("unavailable" as const),
    ),
  );
}
