import { DateString, TimeZone } from "@fridgedoor/calendar/model";
import { WeatherCode, type WeatherLocation } from "@fridgedoor/domain/weather";
import { Config, Effect, Layer, Option, Schema, Stream } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { DemoDataEnabled } from "../demo-data.ts";
import { WeatherProvider, WeatherProviderError } from "../weather-provider.ts";

const maxBytes = 16 * 1024;

const celsius = Schema.Finite.check(Schema.isBetween({ minimum: -150, maximum: 150 }));

const isDate = Schema.is(DateString);

const localMinute = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/u),
  Schema.isBetweenLength(16, 16),
  Schema.makeFilter((value) => isDate(value.slice(0, 10)), { expected: "a Gregorian local date" }),
);

const responseSchema = Schema.fromJsonString(
  Schema.Struct({
    timezone: TimeZone,
    current_units: Schema.Struct({ temperature_2m: Schema.Literal("°C") }),
    current: Schema.Struct({
      time: localMinute,
      temperature_2m: celsius,
      weather_code: WeatherCode,
    }),
    daily: Schema.optionalKey(
      Schema.Struct({
        time: Schema.Tuple([DateString]),
        temperature_2m_max: Schema.Tuple([Schema.NullOr(celsius)]),
        temperature_2m_min: Schema.Tuple([Schema.NullOr(celsius)]),
      }),
    ),
  }),
);

const decodeForecast = Schema.decodeEffect(responseSchema);

export const OpenMeteoWeather = Layer.effect(
  WeatherProvider,
  Effect.map(HttpClient.HttpClient, (http) =>
    Effect.fnUntraced(
      function* ({ latitudeTenths, longitudeTenths }: typeof WeatherLocation.Type) {
        const url = new URL("https://api.open-meteo.com/v1/forecast");
        url.search = new URLSearchParams({
          latitude: (latitudeTenths / 10).toFixed(1),
          longitude: (longitudeTenths / 10).toFixed(1),
          temperature_unit: "celsius",
          timezone: "auto",
          forecast_days: "1",
          current: "temperature_2m,weather_code",
          daily: "temperature_2m_max,temperature_2m_min",
        }).toString();

        const response = yield* HttpClient.withScope(http).execute(
          HttpClientRequest.get(url, { headers: { accept: "application/json" } }),
        );

        if (response.status !== 200 || Number(response.headers["content-length"]) > maxBytes)
          return yield* new WeatherProviderError();

        let size = 0;

        const body = yield* response.stream.pipe(
          Stream.tap((chunk) => {
            size += chunk.byteLength;

            return size > maxBytes ? new WeatherProviderError() : Effect.void;
          }),
          Stream.decodeText(),
          Stream.runFold(
            () => "",
            (text, chunk) => text + chunk,
          ),
        );

        const { current, daily, timezone } = yield* decodeForecast(body);
        const forecastDate = current.time.slice(0, 10);
        const high = daily?.temperature_2m_max[0];
        const low = daily?.temperature_2m_min[0];

        return {
          temperature: current.temperature_2m,
          weatherCode: current.weather_code,
          forecastDate,
          timeZone: timezone,
          daily:
            daily?.time[0] === forecastDate && high != null && low != null && high >= low
              ? { high, low }
              : null,
        };
      },
      Effect.scoped,
      Effect.provideService(FetchHttpClient.RequestInit, {
        redirect: "error",
        credentials: "omit",
      }),
      Effect.mapError(() => new WeatherProviderError()),
      Effect.withTracerEnabled(false),
    ),
  ),
);

export const WeatherProviderNode = Layer.unwrap(
  Effect.gen(function* () {
    const provider = yield* Config.Literals(
      ["off", "open-meteo"],
      "FRIDGEDOOR_WEATHER_PROVIDER",
    ).pipe(Config.withDefault("off"));

    const demo = yield* DemoDataEnabled.pipe(Config.withDefault("false"));
    const ci = yield* Config.option(Config.String("CI"));
    const environment = yield* Config.option(Config.String("NODE_ENV"));

    if (
      provider !== "open-meteo" ||
      demo === "true" ||
      Option.isSome(ci) ||
      Option.getOrUndefined(environment) === "test"
    )
      return WeatherProvider.disabled;

    return OpenMeteoWeather.pipe(Layer.provide(FetchHttpClient.layer));
  }),
);
