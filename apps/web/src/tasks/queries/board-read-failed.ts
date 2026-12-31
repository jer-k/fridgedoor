import { Schema } from "effect";
import { readFailureKindFields } from "#api/queries/retry-failed-read";

export class BoardReadFailed extends Schema.TaggedError<
  BoardReadFailed,
  { readonly brand: unique symbol }
>()("BoardReadFailed", {
  ...readFailureKindFields,
  permanent: Schema.optionalKey(Schema.Boolean),
}) {}
