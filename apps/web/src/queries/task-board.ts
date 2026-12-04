import { Query } from "@effect/ui";
import { Member } from "@fridgedoor/domain/calendar";
import { Task, TaskOccurrence, TaskOccurrenceQuery, TaskView } from "@fridgedoor/domain/tasks";
import { Effect, Schema } from "effect";
import { Api } from "../services/api.ts";

class BoardReadFailed extends Schema.TaggedError<
  BoardReadFailed,
  { readonly brand: unique symbol }
>()("BoardReadFailed", {}) {}

export class ListMembers extends Query.Service<ListMembers>()("tasks/ListMembers", {
  success: Schema.Array(Member),
  error: BoardReadFailed,
  staleTime: "30 seconds",
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Api,
      (api) => () => api.members.list().pipe(Effect.mapError(() => new BoardReadFailed())),
    ),
  );
}

export class ListTaskViews extends Query.Service<ListTaskViews>()("tasks/ListTaskViews", {
  success: Schema.Array(TaskView),
  error: BoardReadFailed,
  staleTime: "30 seconds",
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Api,
      (api) => () => api.taskViews.list().pipe(Effect.mapError(() => new BoardReadFailed())),
    ),
  );
}

export class ListTasks extends Query.Service<ListTasks>()("tasks/ListTasks", {
  success: Schema.Array(Task),
  error: BoardReadFailed,
  staleTime: "30 seconds",
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Api,
      (api) => () => api.tasks.list().pipe(Effect.mapError(() => new BoardReadFailed())),
    ),
  );
}

export class ListTaskOccurrences extends Query.Service<ListTaskOccurrences>()(
  "tasks/ListTaskOccurrences",
  {
    args: TaskOccurrenceQuery.fields,
    success: Schema.Array(TaskOccurrence),
    error: BoardReadFailed,
    staleTime: "30 seconds",
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Api,
      (api) => (query) =>
        api.tasks.occurrences({ query }).pipe(Effect.mapError(() => new BoardReadFailed())),
    ),
  );
}
