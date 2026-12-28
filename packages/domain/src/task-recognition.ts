import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { Conflict, DatabaseUnavailable, Id, NotFound } from "./shared.ts";
import { TaskCompletionTarget } from "./tasks.ts";

const revision = Schema.String.check(Schema.isUUID());

export const TaskRecognitionTarget = Schema.Struct({
  ...TaskCompletionTarget.fields,
  memberId: Id,
  completionVersion: revision,
});

export const TaskRecognitionWrite = Schema.Struct({
  ...TaskRecognitionTarget.fields,
  recognitionVersion: revision,
  starred: Schema.Boolean,
});

export type TaskRecognitionWrite = typeof TaskRecognitionWrite.Type;

/** A reviewable completion. A non-null star timestamp represents one credited star. */
export const TaskRecognition = Schema.Struct({
  ...TaskRecognitionTarget.fields,
  recognitionVersion: revision,
  completedAt: Schema.String,
  starredAt: Schema.NullOr(Schema.String),
});

export type TaskRecognition = typeof TaskRecognition.Type;

export const TaskRecognitionQuery = Schema.Struct({
  taskId: Schema.optionalKey(Id),
  memberId: Schema.optionalKey(Id),
});

export type TaskRecognitionQuery = typeof TaskRecognitionQuery.Type;

const unavailable = DatabaseUnavailable.pipe(HttpApiSchema.status(503));

export class TaskRecognitionGroup extends HttpApiGroup.make("taskRecognition").add(
  HttpApiEndpoint.get("list", "/api/task-recognition", {
    query: TaskRecognitionQuery,
    success: Schema.Array(TaskRecognition),
    error: unavailable,
  }),
  HttpApiEndpoint.put("set", "/api/task-recognition", {
    payload: TaskRecognitionWrite,
    success: TaskRecognition,
    error: [
      NotFound.pipe(HttpApiSchema.status(404)),
      Conflict.pipe(HttpApiSchema.status(409)),
      unavailable,
    ],
  }),
) {}
