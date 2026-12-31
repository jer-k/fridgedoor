import { Occurrence, TimeValue, TimeZone } from "@fridgedoor/calendar/model";
import { StoredEvent } from "@fridgedoor/domain/calendar";
import { Version } from "@fridgedoor/domain/shared";
import { Effect, Layer, Schema } from "effect";
import { Query } from "effect/ui";
import {
  LoadSeriesValidator,
  SeriesValidationUnavailable,
} from "../services/load-series-validator.ts";

export const CheckedSeriesOccurrence = Schema.Struct({
  version: Version,
  timeZone: TimeZone,
  occurrence: Occurrence,
});

export class CheckSeriesOccurrence extends Query.Service<CheckSeriesOccurrence>()(
  "calendar/CheckSeriesOccurrence",
  {
    args: { stored: StoredEvent, recurrenceId: TimeValue, timeZone: TimeZone },
    success: Schema.NullOr(CheckedSeriesOccurrence),
    error: SeriesValidationUnavailable,
    staleTime: "Infinity",
  },
) {
  static readonly layerNoDeps = this.toLayer(
    Effect.map(
      LoadSeriesValidator,
      (load) =>
        ({ stored, recurrenceId, timeZone }) =>
          Effect.map(load, ({ seriesOccurrence }) => {
            const occurrence = seriesOccurrence(stored, recurrenceId, timeZone);

            return occurrence === undefined
              ? null
              : { version: stored.version, timeZone, occurrence };
          }),
    ),
  );

  static readonly layer = this.layerNoDeps.pipe(Layer.provide(LoadSeriesValidator.layer));
}
