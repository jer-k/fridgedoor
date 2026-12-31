import { Schema } from "effect";
import { readFailureKindFields } from "#api/queries/retry-failed-read";

export class CalendarReadFailed extends Schema.TaggedError<
  CalendarReadFailed,
  { readonly brand: unique symbol }
>()("CalendarReadFailed", {
  ...readFailureKindFields,
  permanent: Schema.optionalKey(Schema.Boolean),
}) {}
