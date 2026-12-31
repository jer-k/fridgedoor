import { Schema } from "effect";
import { readFailureKindFields } from "#api/queries/retry-failed-read";

export class DinnerReadFailed extends Schema.TaggedError<
  DinnerReadFailed,
  { readonly brand: unique symbol }
>()("DinnerReadFailed", {
  ...readFailureKindFields,
  permanent: Schema.optionalKey(Schema.Boolean),
}) {}
