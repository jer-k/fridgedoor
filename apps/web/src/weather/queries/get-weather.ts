import { HouseholdWeather, WeatherSettings } from "@fridgedoor/domain/weather";
import { Effect } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Query } from "effect/ui";
import { WeatherApi } from "#api/services/api";
import { retryFailedRead } from "#api/queries/retry-failed-read";
import { WeatherReadFailed, weatherRead } from "./weather-read.ts";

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
