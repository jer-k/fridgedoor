import { HouseholdWeather, WeatherSettings } from "@fridgedoor/domain/weather";
import { Effect, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Query } from "effect/ui";
import { WeatherApi } from "../services/api.ts";
import { retryFailedRead } from "./retry-failed-read.ts";

export class WeatherReadFailed extends Schema.TaggedError<
  WeatherReadFailed,
  { readonly brand: unique symbol }
>()("WeatherReadFailed", {}) {}

const weatherRead = <A, E>(read: Effect.Effect<A, E>) =>
  read.pipe(
    Effect.timeout("6 seconds"),
    Effect.mapError(() => new WeatherReadFailed()),
  );

export class GetWeatherSettings extends Query.Service<GetWeatherSettings>()("weather/GetSettings", {
  success: WeatherSettings,
  error: WeatherReadFailed,
  staleTime: 0,
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(WeatherApi, (api) => () => weatherRead(api.weather.getSettings())),
  );
}

export class GetWeather extends Query.Service<GetWeather>()("weather/GetWeather", {
  args: { version: WeatherSettings.fields.version },
  success: HouseholdWeather,
  error: WeatherReadFailed,
  staleTime: 0,
  refetchInterval: (result) =>
    AsyncResult.isSuccess(result) && result.value.status === "disabled" ? undefined : "1 minute",
}) {
  static readonly layer = this.toLayer(
    Effect.map(WeatherApi, (api) => () => weatherRead(api.weather.get())),
  );
}
