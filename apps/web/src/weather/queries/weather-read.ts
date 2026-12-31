import { Effect, Schema } from "effect";
import { readFailureKind, readFailureKindFields } from "#api/queries/retry-failed-read";

export class WeatherReadFailed extends Schema.TaggedError<
  WeatherReadFailed,
  { readonly brand: unique symbol }
>()("WeatherReadFailed", readFailureKindFields) {}

export const weatherRead = <A, E extends { readonly _tag: string }>(read: Effect.Effect<A, E>) =>
  read.pipe(
    Effect.timeout("6 seconds"),
    Effect.mapError((error) => new WeatherReadFailed(readFailureKind(error))),
  );
