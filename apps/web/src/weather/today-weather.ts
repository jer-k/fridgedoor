import { reportReadOutage } from "#components/read-outage-notice";
import { shownReadValue } from "#domain/read-outage";
import { GetWeather } from "#queries/weather";
import { UtcDateTime } from "@fridgedoor/calendar/model";
import { WeatherSettings, type WeatherCode } from "@fridgedoor/domain/weather";
import { Clock, Effect, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Subscription, UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import "./today-weather.css";

const condition = {
  0: "Clear",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Freezing fog",
  51: "Light drizzle",
  53: "Drizzle",
  55: "Heavy drizzle",
  56: "Light freezing drizzle",
  57: "Heavy freezing drizzle",
  61: "Light rain",
  63: "Rain",
  65: "Heavy rain",
  66: "Light freezing rain",
  67: "Heavy freezing rain",
  71: "Light snow",
  73: "Snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Light rain showers",
  81: "Rain showers",
  82: "Heavy rain showers",
  85: "Light snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorms",
  96: "Thunderstorms with hail",
  99: "Thunderstorms with heavy hail",
} satisfies Record<typeof WeatherCode.Type, string>;

const freshFor = 15 * 60_000;

const usableFor = 60 * 60_000;

const Message = UiSchema.TaggedEnum({
  ReceivedForecast: { version: WeatherSettings.fields.version },
  ExpiredForecast: { fetchedAt: UtcDateTime },
});

const WeatherEvents = UiSchema.TaggedEnum({ DetectedNewerWeather: {} });

export const TodayWeather = Html.component({
  name: "TodayWeather",
  props: Schema.Struct({
    version: WeatherSettings.fields.version,
    locale: Schema.String,
    now: UtcDateTime,
  }),
  model: Schema.NullOr(UtcDateTime),
  message: Message,
  events: WeatherEvents,
  restore: false,
  queries: {
    weather: {
      query: GetWeather,
      args: ({ props }) => ({ version: props.version }),
      dropPrevious: true,
      onChange: (result) =>
        AsyncResult.isSuccess(result) && !result.waiting
          ? Message.ReceivedForecast({ version: result.value.version })
          : undefined,
    },
  },
}).make({
  init: () => null,
  update: {
    ReceivedForecast: ($, { version }) =>
      version > $.props.version ? $.emit(WeatherEvents.DetectedNewerWeather()) : $.model,
    ExpiredForecast: (_, { fetchedAt }) => fetchedAt,
  },
  subscriptions: ({ props, queries }) => {
    const reading = AsyncResult.getOrElse(queries.weather, () => null);

    return [
      reading !== null &&
        reading.version === props.version &&
        "fetchedAt" in reading &&
        Subscription.make("expire-weather", reading.fetchedAt, (fetchedAt) =>
          Stream.fromEffect(
            Effect.gen(function* () {
              const deadline = Temporal.Instant.from(fetchedAt).epochMilliseconds + usableFor;

              let now = yield* Clock.currentTimeMillis;

              while (now < deadline) {
                yield* Effect.sleep(deadline - now);
                now = yield* Clock.currentTimeMillis;
              }

              return Message.ExpiredForecast({ fetchedAt });
            }),
          ),
        ),
    ];
  },
  view: (h, expiredAt) => {
    const result = h.queries.weather;

    const reading = shownReadValue(result);
    const { version, locale, now } = h.props;

    if (reading === undefined || reading.version !== version || !("fetchedAt" in reading))
      return View.text("");

    const instant = Temporal.Instant.from(now);

    const age =
      instant.epochMilliseconds - Temporal.Instant.from(reading.fetchedAt).epochMilliseconds;

    if (age >= usableFor || reading.fetchedAt === expiredAt) return View.text("");

    const daily =
      reading.forecastDate === instant.toZonedDateTimeISO(reading.timeZone).toPlainDate().toString()
        ? reading.daily
        : null;

    const number = new Intl.NumberFormat(locale, {
      maximumFractionDigits: 0,
      signDisplay: "negative",
    });

    const unit = reading.unit === "celsius" ? "°C" : "°F";
    const { attribution } = reading;

    return h.div
      .class("today-weather")
      .attr("role", "group")
      .attr("aria-label", "Weather")
      .children(
        reportReadOutage(h, [result]),
        h.p
          .class("today-weather-conditions")
          .children(
            h.strong(`${number.format(reading.temperature)}${unit}`),
            h.span(condition[reading.weatherCode]),
            daily !== null &&
              h.span(`High ${number.format(daily.high)}° · Low ${number.format(daily.low)}°`),
            (age >= freshFor || reading.status === "stale") && h.small("Stale reading"),
          ),
        h.p
          .class("today-weather-credit")
          .children(
            h.a
              .attrs({ href: attribution.url, target: "_blank", rel: "noopener noreferrer" })
              .children(`Weather data by ${attribution.name}`),
            " · ",
            h.a
              .attrs({ href: attribution.licenseUrl, target: "_blank", rel: "noopener noreferrer" })
              .children("CC BY 4.0"),
            attribution.convertedToFahrenheit ? " · Rounded and converted to °F" : " · Rounded",
          ),
      );
  },
});
