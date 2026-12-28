import { Schema } from "effect";

export const Id = Schema.String.check(Schema.isNonEmpty());

export const Version = Schema.String.check(Schema.isNonEmpty());

export class NotFound extends Schema.TaggedError<NotFound, { readonly brand: unique symbol }>()(
  "NotFound",
  { id: Id },
) {}

export class Conflict extends Schema.TaggedError<Conflict, { readonly brand: unique symbol }>()(
  "Conflict",
  { id: Id },
) {}

export class AllowanceReviewRequired extends Schema.TaggedError<
  AllowanceReviewRequired,
  { readonly brand: unique symbol }
>()("AllowanceReviewRequired", { id: Id, memberId: Id }) {}

/** The database could not be reached. Groups map it to HTTP 503. */
export class DatabaseUnavailable extends Schema.TaggedError<
  DatabaseUnavailable,
  { readonly brand: unique symbol }
>()("DatabaseUnavailable", {}) {}
