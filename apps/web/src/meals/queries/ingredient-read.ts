import { Predicate, Schema } from "effect";

export const ReadError = Schema.Literals(["missing", "unavailable"]);

export function readError(error: { readonly _tag: string }): typeof ReadError.Type {
  return Predicate.isTagged(error, "NotFound") ? "missing" : "unavailable";
}
