import { Option, Predicate } from "effect";
import { AsyncResult } from "effect/reactivity";
import type { DisplayReadFailed } from "../display/display-preferences.ts";

/** Retry a watched read only while its last attempt failed transiently. */
export const retryFailedRead = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  AsyncResult.isFailure(result) &&
  !Option.exists(
    AsyncResult.error(result),
    (error) =>
      error === "missing" ||
      error === "invalid" ||
      (Predicate.hasProperty(error, "missing") && error.missing === true) ||
      (Predicate.hasProperty(error, "permanent") && error.permanent === true),
  )
    ? ("5 seconds" as const)
    : undefined;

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
