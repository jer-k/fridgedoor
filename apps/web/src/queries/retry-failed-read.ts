import { Cause, Option, Predicate, Schema } from "effect";
import { HttpClientError } from "effect/http";
import { isTransientRead } from "#domain/read-outage";
import { AsyncResult } from "effect/reactivity";
import type { DisplayReadFailed } from "../display/display-preferences.ts";

/** Retry a watched read only while its last attempt failed transiently. */
export const retryFailedRead = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  isTransientRead(result) ? ("5 seconds" as const) : undefined;

/** Classify failures without retaining transport details. */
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

/** A retry keeps its failure visible. Loading indicators describe reads without a settled failure. */
export const readWaiting = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  result.waiting && !AsyncResult.isFailure(result);

/** Mark domain responses that will fail again for the same read arguments. */
export const permanentReadError = (error: { readonly _tag: string }) =>
  Predicate.isTagged(error, "NotFound") ||
  Predicate.isTagged(error, "InvalidCalendarRequest") ||
  Predicate.isTagged(error, "InvalidPreparationRequest") ||
  Predicate.isTagged(error, "InvalidDinnerRange") ||
  Predicate.isTagged(error, "InvalidTaskRequest") ||
  Predicate.isTagged(error, "UnknownTaskMember");

/** A display storage failure needs a storage or display change before another read. */
export const retryDisplayRead = (result: AsyncResult.AsyncResult<unknown, DisplayReadFailed>) =>
  Option.exists(AsyncResult.error(result), ({ reason }) => reason === "storage")
    ? undefined
    : retryFailedRead(result);
