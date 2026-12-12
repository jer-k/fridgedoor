import { Member } from "@fridgedoor/domain/calendar";
import { TaskRecognition } from "@fridgedoor/domain/task-recognition";
import { Task } from "@fridgedoor/domain/tasks";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { Api } from "../services/api.ts";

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
  { success: RecognitionReview, error: RecognitionReadFailed, staleTime: 0 },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Api,
      (api) => () =>
        Effect.all(
          {
            completions: api.taskRecognition.list({ query: {} }),
            members: api.members.list(),
            tasks: api.tasks.list(),
          },
          { concurrency: 3 },
        ).pipe(
          Effect.timeout("8 seconds"),
          Effect.mapError(() => new RecognitionReadFailed()),
        ),
    ),
  );
}
