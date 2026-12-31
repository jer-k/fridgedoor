import { Query } from "effect/ui";
import { TaskRoutineQuery, VersionedTaskRoutine } from "@fridgedoor/domain/tasks";
import { Effect, Schema } from "effect";
import { TasksApi } from "#api/services/api";
import {
  permanentReadError,
  readFailureKind,
  retryFailedRead,
} from "#api/queries/retry-failed-read";
import { BoardReadFailed } from "./board-read-failed.ts";

export class GetTaskRoutine extends Query.Service<GetTaskRoutine>()("tasks/GetTaskRoutine", {
  args: { ...TaskRoutineQuery.fields, zoneVersion: Schema.optional(Schema.Natural) },
  success: VersionedTaskRoutine,
  error: BoardReadFailed,
  staleTime: "30 seconds",
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      TasksApi,
      (api) =>
        ({ zoneVersion: _version, ...query }) =>
          api.tasks.routine({ query }).pipe(
            Effect.timeout("30 seconds"),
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
