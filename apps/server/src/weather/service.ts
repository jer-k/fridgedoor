import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import {
  type HouseholdWeather,
  weatherAttribution,
  WeatherConfigurationDisabled,
  type WeatherSettings,
  type WeatherSettingsWrite,
} from "@fridgedoor/domain/weather";
import { Clock, Context, Effect, Layer, Option, Semaphore } from "effect";
import { SqlClient } from "effect/sql";
import { weatherSettingsTable } from "../migrations/index.ts";
import { WeatherProvider, type WeatherObservation } from "./provider.ts";
import { HouseholdChanges } from "../changes/household-changes.ts";

const freshFor = 15 * 60_000;

const staleFor = 60 * 60_000;

const retryAfter = 60_000;

const maxVersion = 2_147_483_647;

const elapsedMillis = Clock.monotonicTimeNanos.pipe(
  Effect.map((nanos) => Number(nanos / 1_000_000n)),
);

interface SettingsRow {
  readonly version: number;
  readonly unit: typeof WeatherSettings.Type.unit;
  readonly latitude_tenths: number | null;
  readonly longitude_tenths: number | null;
}

interface CachedWeather {
  readonly version: number;
  readonly weather: WeatherObservation;
  readonly fetchedAt: number;
  readonly receivedAt: number;
}

function temperature(value: number, unit: typeof WeatherSettings.Type.unit): number {
  return unit === "celsius" ? value : Math.round(((value * 9) / 5 + 32) * 10) / 10;
}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const { notify } = yield* HouseholdChanges;
  const provider = yield* WeatherProvider;
  const reads = yield* Semaphore.make(1);
  const table = sql(weatherSettingsTable);
  const canConfigure = provider !== null;
  let cached: CachedWeather | undefined;
  let nextAttemptAt = -Infinity;

  const readRow = Effect.gen(function* () {
    const [row] = yield* sql<SettingsRow>`
      SELECT version, unit, latitude_tenths, longitude_tenths FROM ${table} WHERE id = 1
    `.pipe(Effect.mapError(() => new DatabaseUnavailable()));

    if (row === undefined) return yield* new DatabaseUnavailable();

    return row;
  });

  function settings(row: SettingsRow): typeof WeatherSettings.Type {
    const {
      version,
      unit,
      latitude_tenths: latitudeTenths,
      longitude_tenths: longitudeTenths,
    } = row;

    const location =
      canConfigure && latitudeTenths !== null && longitudeTenths !== null
        ? { latitudeTenths, longitudeTenths }
        : null;

    return { version, unit, location, canConfigure };
  }

  const getSettings = readRow.pipe(Effect.map(settings));

  const updateSettings = Effect.fnUntraced(
    function* ({ version, unit, location }: typeof WeatherSettingsWrite.Type) {
      if (!canConfigure && location !== null) return yield* new WeatherConfigurationDisabled();

      const latitude = location?.latitudeTenths ?? null;
      const longitude = location?.longitudeTenths ?? null;

      const [row] = yield* sql<SettingsRow>`
        UPDATE ${table} SET version = version + 1, unit = ${unit},
          latitude_tenths = ${latitude}, longitude_tenths = ${longitude}
        WHERE id = 1 AND version = ${version} AND version < ${maxVersion}
          AND (unit <> ${unit} OR latitude_tenths IS DISTINCT FROM ${latitude}
            OR longitude_tenths IS DISTINCT FROM ${longitude})
        RETURNING version, unit, latitude_tenths, longitude_tenths
      `;

      if (row !== undefined) {
        yield* sql.afterCommit(
          Effect.sync(() => {
            if (cached !== undefined && cached.version < row.version) cached = undefined;
          }),
        );
        yield* notify;

        return settings(row);
      }

      const current = yield* readRow;

      if (
        (version === current.version || version === current.version - 1) &&
        current.unit === unit &&
        current.latitude_tenths === latitude &&
        current.longitude_tenths === longitude
      )
        return settings(current);

      return yield* new Conflict({ id: "weather" });
    },
    sql.withTransaction,
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  function reading(
    now: number,
    settings: typeof WeatherSettings.Type,
  ): typeof HouseholdWeather.Type {
    const { version, unit, location } = settings;

    if (location === null) return { status: "disabled", version };

    if (cached?.version !== version) return { status: "unavailable", version };

    if (now - cached.receivedAt >= staleFor) {
      cached = undefined;

      return { status: "unavailable", version };
    }

    const { weather, fetchedAt, receivedAt } = cached;
    const { daily } = weather;

    return {
      ...weather,
      status: now - receivedAt < freshFor ? "fresh" : "stale",
      version,
      unit,
      attribution: { ...weatherAttribution, convertedToFahrenheit: unit === "fahrenheit" },
      fetchedAt: new Date(fetchedAt).toISOString().slice(0, 19) + "Z",
      temperature: temperature(weather.temperature, unit),
      daily:
        daily === null
          ? null
          : { high: temperature(daily.high, unit), low: temperature(daily.low, unit) },
    };
  }

  const get = Effect.fnUntraced(function* () {
    const now = yield* elapsedMillis;
    const settings = yield* getSettings;
    const { location, version } = settings;

    if (
      provider === null ||
      location === null ||
      now < nextAttemptAt ||
      (cached?.version === version && now - cached.receivedAt < freshFor)
    )
      return reading(now, settings);

    nextAttemptAt = now + retryAfter;

    const result = yield* provider(location).pipe(
      Effect.map(Option.some),
      Effect.catchTag("WeatherProviderError", () => Effect.succeed(Option.none())),
      Effect.timeoutOrElse({ duration: "4 seconds", orElse: () => Effect.succeed(Option.none()) }),
    );

    const fetchedAt = yield* Clock.currentTimeMillis;
    const receivedAt = yield* elapsedMillis;
    const current = yield* getSettings;

    if (current.version === version && Option.isSome(result)) {
      cached = { version, fetchedAt, receivedAt, weather: result.value };
    }

    return reading(receivedAt, current);
  }, reads.withPermits(1));

  return { getSettings, updateSettings, get };
});

/** Household weather settings and cached readings from the configured provider. */
export class WeatherService extends Context.Service<WeatherService, Effect.Success<typeof make>>()(
  "@fridgedoor/server/WeatherService",
) {
  static readonly layer = Layer.effect(this, make);
}
