import type { DateString, TimeZone } from "@fridgedoor/calendar/model";
import type { WeatherCode, WeatherLocation } from "@fridgedoor/domain/weather";
import { Context, Data, type Effect, Layer } from "effect";

export interface WeatherObservation {
  readonly temperature: number;
  readonly weatherCode: typeof WeatherCode.Type;
  readonly forecastDate: typeof DateString.Type;
  readonly timeZone: typeof TimeZone.Type;
  readonly daily: { readonly high: number; readonly low: number } | null;
}

export class WeatherProviderError extends Data.TaggedError("WeatherProviderError") {}

type GetWeather = (
  location: typeof WeatherLocation.Type,
) => Effect.Effect<WeatherObservation, WeatherProviderError>;

export class WeatherProvider extends Context.Service<WeatherProvider, GetWeather | null>()(
  "@fridgedoor/server/WeatherProvider",
) {
  static readonly disabled = Layer.succeed(this, null);
}
