import { Query } from "effect/ui";
import {
  Task,
  TaskOccurrenceQuery,
  TaskRoutineQuery,
  TaskStreaks,
  TaskStreaksQuery,
  TaskView,
  VersionedTaskOccurrence,
  VersionedTaskRoutine,
} from "@fridgedoor/domain/tasks";
import { Effect, Schema } from "effect";
import { TasksApi } from "../services/api.ts";
import {
  permanentReadError,
  readFailureKind,
  readFailureKindFields,
  retryFailedRead,
} from "./retry-failed-read.ts";

export class BoardReadFailed extends Schema.TaggedError<
  BoardReadFailed,
  { readonly brand: unique symbol }
>()("BoardReadFailed", {
  ...readFailureKindFields,
  permanent: Schema.optionalKey(Schema.Boolean),
}) {}

export class ListTaskViews extends Query.Service<ListTaskViews>()("tasks/ListTaskViews", {
  success: Schema.Array(TaskView),
  error: BoardReadFailed,
  staleTime: "30 seconds",
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      TasksApi,
      (api) => () =>
        api.taskViews.list().pipe(
          Effect.timeout("30 seconds"),
          Effect.mapError((error) => new BoardReadFailed(readFailureKind(error))),
        ),
    ),
  );
}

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
