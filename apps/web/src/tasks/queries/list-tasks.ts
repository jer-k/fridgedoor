import { Query } from "effect/ui";
import { Task } from "@fridgedoor/domain/tasks";
import { Effect, Schema } from "effect";
import { TasksApi } from "#api/services/api";
import { readFailureKind, retryFailedRead } from "#api/queries/retry-failed-read";
import { BoardReadFailed } from "./board-read-failed.ts";

export class ListTasks extends Query.Service<ListTasks>()("tasks/ListTasks", {
  success: Schema.Array(Task),
  error: BoardReadFailed,
  staleTime: "30 seconds",
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      TasksApi,
      (api) => () =>
        api.tasks.list().pipe(
          Effect.timeout("30 seconds"),
          Effect.mapError((error) => new BoardReadFailed(readFailureKind(error))),
        ),
    ),
  );
}
