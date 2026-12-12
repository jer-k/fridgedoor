import { assert, it } from "@effect/vitest";
import { ConfigProvider, Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { OpenMeteoWeather, WeatherProviderNode } from "../../src/node/weather-provider.ts";
import { WeatherProvider, WeatherProviderError } from "../../src/weather-provider.ts";

const location = { latitudeTenths: 0, longitudeTenths: -1400 };

const forecast = {
  timezone: "Etc/GMT+9",
  current_units: { temperature_2m: "°C" },
  current: { time: "2026-12-12T06:00", temperature_2m: 16.2, weather_code: 3 },
  daily: {
    time: ["2026-12-12"],
    temperature_2m_max: [17.8],
    temperature_2m_min: [12.4],
  },
};

const sample = {
  timeZone: "Etc/GMT+9",
  forecastDate: "2026-12-12",
  temperature: 16.2,
  weatherCode: 3 as const,
  daily: { high: 17.8, low: 12.4 },
};

const fetchWeather = Effect.fnUntraced(
  function* (fetch: typeof globalThis.fetch) {
    const provider = yield* WeatherProvider;

    if (provider === null) return yield* Effect.die("Missing provider");

    return yield* provider(location).pipe(Effect.provideService(FetchHttpClient.Fetch, fetch));
  },
  Effect.provide(OpenMeteoWeather.pipe(Layer.provide(FetchHttpClient.layer))),
);

it.effect("requests a fixed forecast with coarse coordinates and redirect protection", () =>
  Effect.gen(function* () {
    const reading = yield* fetchWeather((input, options) => {
      const url = new URL(String(input));

      assert.equal(url.origin + url.pathname, "https://api.open-meteo.com/v1/forecast");
      assert.deepEqual(Object.fromEntries(url.searchParams), {
        latitude: "0.0",
        longitude: "-140.0",
        timezone: "auto",
        forecast_days: "1",
        temperature_unit: "celsius",
        current: "temperature_2m,weather_code",
        daily: "temperature_2m_max,temperature_2m_min",
      });
      assert.equal(options?.redirect, "error");
      assert.equal(options?.credentials, "omit");

      return Promise.resolve(Response.json({ ...forecast, latitude: 0.04, longitude: -140.04 }));
    });

    assert.deepEqual(reading, sample);
  }),
);

it.effect("omits daily values for a different day or incomplete range", () =>
  Effect.gen(function* () {
    for (const daily of [
      undefined,
      { ...forecast.daily, time: ["2026-12-13"] },
      { ...forecast.daily, temperature_2m_max: [null] },
      { ...forecast.daily, temperature_2m_min: [18] },
    ]) {
      const reading = yield* fetchWeather(() =>
        Promise.resolve(Response.json({ ...forecast, daily })),
      );

      assert.deepEqual(reading, { ...sample, daily: null });
    }
  }),
);

it.effect("turns invalid or oversized upstream responses into a sanitized error", () =>
  Effect.gen(function* () {
    for (const response of [
      Response.redirect("https://example.test"),
      Response.json({ ...forecast, timezone: "Not/AZone" }),
      Response.json({ ...forecast, current: { ...forecast.current, time: "2026-02-30T12:00" } }),
      Response.json({ ...forecast, current: { ...forecast.current, weather_code: 15 } }),
      Response.json({ ...forecast, current: { ...forecast.current, temperature_2m: null } }),
      Response.json({ ...forecast, current_units: { temperature_2m: "°F" } }),
      Response.json({ ...forecast, padding: "x".repeat(16 * 1024) }),
      new Response("{broken"),
    ]) {
      const failure = yield* fetchWeather(() => Promise.resolve(response)).pipe(Effect.flip);

      assert.deepEqual(failure, new WeatherProviderError());
    }
  }),
);

it.effect("keeps the provider off by default, in demo mode, in CI and under Node tests", () =>
  Effect.gen(function* () {
    const optIn = { FRIDGEDOOR_WEATHER_PROVIDER: "open-meteo" };

    for (const env of [
      {},
      { ...optIn, FRIDGEDOOR_DEMO_DATA: "true" },
      { ...optIn, CI: "true" },
      { ...optIn, NODE_ENV: "test" },
    ]) {
      const layer = WeatherProviderNode.pipe(
        Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))),
      );

      assert.isNull(yield* Effect.provide(WeatherProvider, layer));
    }

    const privateNode = WeatherProviderNode.pipe(
      Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(optIn))),
    );

    assert.isFunction(yield* Effect.provide(WeatherProvider, privateNode));
  }),
);
