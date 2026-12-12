import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { Conflict, Id, NotFound } from "./calendar.ts";
import { DatabaseUnavailable } from "./health.ts";
import { TaskCompletionTarget } from "./tasks.ts";

/** A personal slot and the exact done completion being reviewed. */
export const TaskRecognitionTarget = Schema.Struct({
  ...TaskCompletionTarget.fields,
  memberId: Id,
  completionVersion: Schema.String.check(Schema.isUUID()),
});

/** Decoded request for awarding one star to a personal completion. */
export type TaskRecognitionTarget = typeof TaskRecognitionTarget.Type;

/** A reviewable completion. A non-null star timestamp represents one credited star. */
export const TaskRecognition = Schema.Struct({
  ...TaskRecognitionTarget.fields,
  completedAt: Schema.String,
  starredAt: Schema.NullOr(Schema.String),
});

/** Decoded review state of a done personal slot. */
export type TaskRecognition = typeof TaskRecognition.Type;

/** Optional filters for reading reviewable completions and credited stars. */
export const TaskRecognitionQuery = Schema.Struct({
  taskId: Schema.optionalKey(Id),
  memberId: Schema.optionalKey(Id),
});

/** Decoded filters for reading task recognition. */
export type TaskRecognitionQuery = typeof TaskRecognitionQuery.Type;

const unavailable = DatabaseUnavailable.pipe(HttpApiSchema.status(503));

/** Household review of recorded personal completions and retry-safe explicit star awards. */
export class TaskRecognitionGroup extends HttpApiGroup.make("taskRecognition").add(
  HttpApiEndpoint.get("list", "/api/task-recognition", {
    query: TaskRecognitionQuery,
    success: Schema.Array(TaskRecognition),
    error: unavailable,
  }),
  HttpApiEndpoint.put("award", "/api/task-recognition", {
    payload: TaskRecognitionTarget,
    success: TaskRecognition,
    error: [
      NotFound.pipe(HttpApiSchema.status(404)),
      Conflict.pipe(HttpApiSchema.status(409)),
      unavailable,
    ],
  }),
) {}
