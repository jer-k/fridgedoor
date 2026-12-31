import { Query } from "effect/ui";
import { TaskRoutineQuery, TaskStreaks, TaskStreaksQuery } from "@fridgedoor/domain/tasks";
import { Effect, Schema } from "effect";
import { TasksApi } from "#api/services/api";
import {
  permanentReadError,
  readFailureKind,
  retryFailedRead,
} from "#api/queries/retry-failed-read";
import { BoardReadFailed } from "./board-read-failed.ts";

export class ReadTaskStreaks extends Query.Service<ReadTaskStreaks>()("tasks/ReadTaskStreaks", {
  args: {
    ...TaskStreaksQuery.fields,
    memberRevisions: Schema.String,
    day: TaskRoutineQuery.fields.day,
    zoneVersion: Schema.optional(Schema.Natural),
  },
  success: TaskStreaks,
  error: BoardReadFailed,
  staleTime: 0,
  refetchInterval: retryFailedRead,
  idleTimeToLive: 0,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      TasksApi,
      ({ tasks }) =>
        ({ day: _day, zoneVersion: _version, memberRevisions: _members, ...query }) =>
          tasks.streaks({ query }).pipe(
            Effect.timeout("8 seconds"),
            Effect.mapError(
              (error) =>
                new BoardReadFailed({
                  ...readFailureKind(error),
                  permanent: permanentReadError(error),
                }),
            ),
          ),
    ),
  );
}
