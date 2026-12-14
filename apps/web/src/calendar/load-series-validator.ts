import { Context, Effect, Layer, Schema } from "effect";

export class SeriesValidationUnavailable extends Schema.TaggedError<
  SeriesValidationUnavailable,
  { readonly brand: unique symbol }
>()("SeriesValidationUnavailable", {}) {}

export class LoadSeriesValidator extends Context.Service<
  LoadSeriesValidator,
  Effect.Effect<typeof import("./series-edit-validator.ts"), SeriesValidationUnavailable>
>()("calendar/LoadSeriesValidator") {
  static readonly layer = Layer.succeed(
    this,
    Effect.tryPromise({
      try: () => import("./series-edit-validator.ts"),
      catch: () => new SeriesValidationUnavailable(),
    }),
  );
}
