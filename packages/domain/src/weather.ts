import { DateString, TimeZone, UtcDateTime } from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
} from "effect/http-api";
import { Conflict } from "./calendar.ts";
import { DatabaseUnavailable } from "./health.ts";

/** Temperature unit for all readings in a forecast. */
export const WeatherUnit = Schema.Literals(["celsius", "fahrenheit"]);

/** Explicitly chosen coordinates, in signed integer tenths of a degree. */
export const WeatherLocation = Schema.Struct({
  latitudeTenths: Schema.Int.check(Schema.isBetween({ minimum: -900, maximum: 900 })),
  longitudeTenths: Schema.Int.check(Schema.isBetween({ minimum: -1800, maximum: 1800 })),
});

const version = Schema.Natural.check(Schema.isLessThanOrEqualTo(2_147_483_647));

/** Full replacement with the expected revision. Null clears the location and turns weather off. */
export const WeatherSettingsWrite = Schema.Struct({
  version,
  unit: WeatherUnit,
  location: Schema.NullOr(WeatherLocation),
});

/** Household weather settings. Only a weather-enabled installation returns the saved location. */
export const WeatherSettings = Schema.Struct({
  ...WeatherSettingsWrite.fields,
  canConfigure: Schema.Boolean,
});

/** WMO weather interpretation codes returned by Open-Meteo. */
export const WeatherCode = Schema.Literals([
  0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86,
  95, 96, 99,
]);

/** Attribution links to display next to any Open-Meteo readings. */
export const weatherAttribution = {
  name: "Open-Meteo",
  url: "https://open-meteo.com/",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
} as const;

/** Credit and unit-conversion information for non-TypeScript clients. */
export const WeatherCredit = Schema.Struct({
  name: Schema.Literal(weatherAttribution.name),
  url: Schema.Literal(weatherAttribution.url),
  licenseUrl: Schema.Literal(weatherAttribution.licenseUrl),
  convertedToFahrenheit: Schema.Boolean,
});

/** Weather for the current settings revision, without the household's coordinates. */
export const HouseholdWeather = Schema.Union([
  Schema.Struct({ status: Schema.Literals(["disabled", "unavailable"]), version }),
  Schema.Struct({
    status: Schema.Literals(["fresh", "stale"]),
    version,
    unit: WeatherUnit,
    attribution: WeatherCredit,
    temperature: Schema.Finite,
    weatherCode: WeatherCode,
    forecastDate: DateString,
    timeZone: TimeZone,
    daily: Schema.NullOr(Schema.Struct({ high: Schema.Finite, low: Schema.Finite })),
    fetchedAt: UtcDateTime,
  }),
]);

/** This installation does not permit saving a weather location. */
export class WeatherConfigurationDisabled extends Schema.TaggedError<
  WeatherConfigurationDisabled,
  { readonly brand: unique symbol }
>()("WeatherConfigurationDisabled", {}) {}

/** Invalid settings input, without submitted values in the error. */
export class InvalidWeatherSettings extends Schema.TaggedError<
  InvalidWeatherSettings,
  { readonly brand: unique symbol }
>()("InvalidWeatherSettings", {}) {}

/** Sanitizes settings decode failures and applies the weather API's cache policy. */
export class WeatherResponsePolicy extends HttpApiMiddleware.Service<WeatherResponsePolicy>()(
  "fridgedoor/WeatherResponsePolicy",
  { error: InvalidWeatherSettings.pipe(HttpApiSchema.status(400)) },
) {}

const databaseUnavailable = DatabaseUnavailable.pipe(HttpApiSchema.status(503));

/** Household weather settings and the current weather read. */
export class WeatherGroup extends HttpApiGroup.make("weather")
  .add(
    HttpApiEndpoint.get("getSettings", "/api/weather/settings", {
      success: WeatherSettings,
      error: databaseUnavailable,
    }),
    HttpApiEndpoint.put("updateSettings", "/api/weather/settings", {
      payload: WeatherSettingsWrite,
      success: WeatherSettings,
      error: [
        WeatherConfigurationDisabled.pipe(HttpApiSchema.status(403)),
        Conflict.pipe(HttpApiSchema.status(409)),
        databaseUnavailable,
      ],
    }).annotate(HttpApi.PayloadParseOptions, { onExcessProperty: "error" }),
    HttpApiEndpoint.get("get", "/api/weather", {
      success: HouseholdWeather,
      error: databaseUnavailable,
    }),
  )
  .middleware(WeatherResponsePolicy) {}
