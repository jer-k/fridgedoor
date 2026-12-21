import { Schema } from "effect";

/** Nonempty string identifying a member, calendar, event UID or other household resource. */
export const Id = Schema.String.check(Schema.isNonEmpty());

/** Opaque nonempty revision token supplied with conditional writes. */
export const Version = Schema.String.check(Schema.isNonEmpty());

/** HTTP 404 for an unknown resource, identified by its ID or UID. */
export class NotFound extends Schema.TaggedError<NotFound, { readonly brand: unique symbol }>()(
  "NotFound",
  { id: Id },
) {}

/** HTTP 409 when a write conflicts with the resource's current state. */
export class Conflict extends Schema.TaggedError<Conflict, { readonly brand: unique symbol }>()(
  "Conflict",
  { id: Id },
) {}

/** Removing a task or member requires resolving the identified member’s allowance first. */
export class AllowanceReviewRequired extends Schema.TaggedError<
  AllowanceReviewRequired,
  { readonly brand: unique symbol }
>()("AllowanceReviewRequired", { id: Id, memberId: Id }) {}

/** The database could not be reached. Groups map it to HTTP 503. */
export class DatabaseUnavailable extends Schema.TaggedError<
  DatabaseUnavailable,
  { readonly brand: unique symbol }
>()("DatabaseUnavailable", {}) {}
