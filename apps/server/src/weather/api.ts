import { FridgedoorApi } from "@fridgedoor/domain/api";
import { InvalidWeatherSettings, WeatherResponsePolicy } from "@fridgedoor/domain/weather";
import { Effect, Layer } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder, HttpApiError } from "effect/http-api";
import { WeatherService } from "./service.ts";

const responsePolicy = Layer.succeed(WeatherResponsePolicy, (response) =>
  response.pipe(
    Effect.map(HttpServerResponse.setHeader("cache-control", "no-store")),
    Effect.mapError((error) =>
      HttpApiError.HttpApiSchemaError.is(error) && error.kind === "Payload"
        ? new InvalidWeatherSettings()
        : error,
    ),
  ),
);

export const WeatherHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "weather",
  Effect.fn(function* (handlers) {
    const weather = yield* WeatherService;

    return handlers
      .handle("getSettings", () => weather.getSettings)
      .handle("updateSettings", ({ payload }) => weather.updateSettings(payload))
      .handle("get", () => weather.get());
  }),
).pipe(Layer.provide(responsePolicy));
