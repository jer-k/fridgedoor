import { Query } from "effect/ui";
import { TaskOccurrenceQuery, VersionedTaskOccurrence } from "@fridgedoor/domain/tasks";
import { Effect, Schema } from "effect";
import { TasksApi } from "#api/services/api";
import {
  permanentReadError,
  readFailureKind,
  retryFailedRead,
} from "#api/queries/retry-failed-read";
import { BoardReadFailed } from "./board-read-failed.ts";

export class ListTaskOccurrences extends Query.Service<ListTaskOccurrences>()(
  "tasks/ListTaskOccurrences",
  {
    args: { ...TaskOccurrenceQuery.fields, zoneVersion: Schema.optional(Schema.Natural) },
    success: Schema.Array(VersionedTaskOccurrence),
    error: BoardReadFailed,
    staleTime: "30 seconds",
    refetchInterval: retryFailedRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      TasksApi,
      (api) =>
        ({ zoneVersion: _version, ...query }) =>
          api.tasks.occurrences({ query }).pipe(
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
