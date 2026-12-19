import { Query } from "effect/ui";
import {
  Task,
  TaskOccurrenceQuery,
  TaskRoutineQuery,
  TaskView,
  VersionedTaskOccurrence,
  VersionedTaskRoutine,
} from "@fridgedoor/domain/tasks";
import { Effect, Schema } from "effect";
import { TasksApi } from "../services/api.ts";

export class BoardReadFailed extends Schema.TaggedError<
  BoardReadFailed,
  { readonly brand: unique symbol }
>()("BoardReadFailed", {}) {}

export class ListTaskViews extends Query.Service<ListTaskViews>()("tasks/ListTaskViews", {
  success: Schema.Array(TaskView),
  error: BoardReadFailed,
  staleTime: "30 seconds",
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      TasksApi,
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
      TasksApi,
      (api) => () => api.tasks.list().pipe(Effect.mapError(() => new BoardReadFailed())),
    ),
  );
}

export class ListTaskOccurrences extends Query.Service<ListTaskOccurrences>()(
  "tasks/ListTaskOccurrences",
  {
    args: { ...TaskOccurrenceQuery.fields, zoneVersion: Schema.optional(Schema.Natural) },
    success: Schema.Array(VersionedTaskOccurrence),
    error: BoardReadFailed,
    staleTime: "30 seconds",
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      TasksApi,
      (api) =>
        ({ zoneVersion: _version, ...query }) =>
          api.tasks.occurrences({ query }).pipe(
            Effect.timeout("8 seconds"),
            Effect.mapError(() => new BoardReadFailed()),
          ),
    ),
  );
}

export class GetTaskRoutine extends Query.Service<GetTaskRoutine>()("tasks/GetTaskRoutine", {
  args: { ...TaskRoutineQuery.fields, zoneVersion: Schema.optional(Schema.Natural) },
  success: VersionedTaskRoutine,
  error: BoardReadFailed,
  staleTime: "30 seconds",
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      TasksApi,
      (api) =>
        ({ zoneVersion: _version, ...query }) =>
          api.tasks.routine({ query }).pipe(Effect.mapError(() => new BoardReadFailed())),
    ),
  );
}
