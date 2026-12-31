import { Schema } from "effect";
import { readFailureKind, readFailureKindFields } from "#api/queries/retry-failed-read";

export class RewardsReadFailed extends Schema.TaggedError<
  RewardsReadFailed,
  { readonly brand: unique symbol }
>()("RewardsReadFailed", {
  ...readFailureKindFields,
  permanent: Schema.optionalKey(Schema.Boolean),
}) {}

export const readFailed = (error: { readonly _tag: string }) =>
  new RewardsReadFailed(readFailureKind(error));
