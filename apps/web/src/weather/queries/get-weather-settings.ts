import { WeatherSettings } from "@fridgedoor/domain/weather";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { WeatherApi } from "#api/services/api";
import { retryFailedRead } from "#api/queries/retry-failed-read";
import { WeatherReadFailed, weatherRead } from "./weather-read.ts";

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
