import { Member } from "@fridgedoor/domain/members";
import { TaskRecognition } from "@fridgedoor/domain/task-recognition";
import { Task } from "@fridgedoor/domain/tasks";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { MembersApi, TaskRecognitionApi, TasksApi } from "#api/services/api";
import { retryFailedRead } from "#api/queries/retry-failed-read";

const RecognitionReview = Schema.Struct({
  completions: Schema.Array(TaskRecognition),
  members: Schema.Array(Member),
  tasks: Schema.Array(Task),
});

export type RecognitionReview = typeof RecognitionReview.Type;

export class RecognitionReadFailed extends Schema.TaggedError<
  RecognitionReadFailed,
  { readonly brand: unique symbol }
>()("RecognitionReadFailed", {}) {}

export class GetRecognitionReview extends Query.Service<GetRecognitionReview>()(
  "household/GetRecognitionReview",
  {
    success: RecognitionReview,
    error: RecognitionReadFailed,
    staleTime: 0,
    refetchInterval: retryFailedRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.all([TaskRecognitionApi, MembersApi, TasksApi]),
      ([{ taskRecognition }, { members }, { tasks }]) =>
        () =>
          Effect.all(
            {
              completions: taskRecognition.list({ query: {} }),
              members: members.list(),
              tasks: tasks.list(),
            },
            { concurrency: 3 },
          ).pipe(
            Effect.timeout("8 seconds"),
            Effect.mapError(() => new RecognitionReadFailed()),
          ),
    ),
  );
}
