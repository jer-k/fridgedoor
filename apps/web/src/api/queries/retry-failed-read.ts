import { Cause, Option, Predicate, Schema } from "effect";
import { HttpClientError } from "effect/http";
import { isTransientRead } from "#domain/api/read-outage";
import { AsyncResult } from "effect/reactivity";
import type { DisplayReadFailed } from "#displays/services/display-preferences";

export const retryFailedRead = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  isTransientRead(result) ? ("5 seconds" as const) : undefined;

export const readFailureKind = (error: { readonly _tag: string }) => ({
  unreachable:
    Cause.isTimeoutError(error) ||
    (HttpClientError.isHttpClientError(error) && Predicate.isTagged(error.reason, "TransportError"))
      ? (true as const)
      : undefined,
});

export const readFailureKindFields = {
  unreachable: Schema.optional(Schema.Literal(true)),
};

export const readWaiting = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  result.waiting && !AsyncResult.isFailure(result);

export const permanentReadError = (error: { readonly _tag: string }) =>
  Predicate.isTagged(error, "NotFound") ||
  Predicate.isTagged(error, "InvalidCalendarRequest") ||
  Predicate.isTagged(error, "InvalidPreparationRequest") ||
  Predicate.isTagged(error, "InvalidDinnerRange") ||
  Predicate.isTagged(error, "InvalidTaskRequest") ||
  Predicate.isTagged(error, "UnknownTaskMember");

export const retryDisplayRead = (result: AsyncResult.AsyncResult<unknown, DisplayReadFailed>) =>
  Option.exists(AsyncResult.error(result), ({ reason }) => reason === "storage")
    ? undefined
    : retryFailedRead(result);
