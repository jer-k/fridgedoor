import { HouseholdWeather, WeatherSettings } from "@fridgedoor/domain/weather";
import { Effect, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Query } from "effect/ui";
import { WeatherApi } from "../services/api.ts";
import { readFailureKind, readFailureKindFields, retryFailedRead } from "./retry-failed-read.ts";

export class WeatherReadFailed extends Schema.TaggedError<
  WeatherReadFailed,
  { readonly brand: unique symbol }
>()("WeatherReadFailed", readFailureKindFields) {}

const weatherRead = <A, E extends { readonly _tag: string }>(read: Effect.Effect<A, E>) =>
  read.pipe(
    Effect.timeout("6 seconds"),
    Effect.mapError((error) => new WeatherReadFailed(readFailureKind(error))),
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
    retryFailedRead(result) ??
    (AsyncResult.isSuccess(result) && result.value.status === "disabled" ? undefined : "1 minute"),
}) {
  static readonly layer = this.toLayer(
    Effect.map(WeatherApi, (api) => () => weatherRead(api.weather.get())),
  );
}
