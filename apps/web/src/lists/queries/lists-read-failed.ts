import { Schema } from "effect";

export class ListsReadFailed extends Schema.TaggedError<
  ListsReadFailed,
  { readonly brand: unique symbol }
>()("ListsReadFailed", {
  missing: Schema.Boolean,
}) {}
