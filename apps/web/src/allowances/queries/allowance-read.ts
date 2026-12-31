import { Effect, Schema } from "effect";

export class AllowancesReadFailed extends Schema.TaggedError<
  AllowancesReadFailed,
  { readonly brand: unique symbol }
>()("AllowancesReadFailed", { permanent: Schema.optionalKey(Schema.Boolean) }) {}

export const read = <A, E>(effect: Effect.Effect<A, E>) =>
  effect.pipe(
    Effect.timeout("8 seconds"),
    Effect.mapError(() => new AllowancesReadFailed()),
  );
