import { SetPreparationCompletion } from "#calendars/components/preparation-items";
import { ListCountdowns } from "#countdowns/queries/list-countdowns";
import { ListDeparturePreparation } from "#calendars/queries/list-departure-preparation";
import { GetDinnerDay } from "#meals/queries/get-dinner-day";
import { ListDepartures } from "#calendars/queries/list-departures";
import { GetWeather } from "#weather/queries/get-weather";
import { GetWeatherSettings } from "#weather/queries/get-weather-settings";
import { DateValue, Event, UtcValue, type Occurrence } from "@fridgedoor/calendar/model";
import { Effect, Layer } from "effect";

export const emptyCountdowns = ListCountdowns.toLayer(() => Effect.succeed([]));

export const emptyDepartures = Layer.mergeAll(
  ListDepartures.toLayer(() => Effect.succeed([])),
  ListDeparturePreparation.toLayer(() => Effect.succeed([])),
  SetPreparationCompletion.toLayer(() => Effect.die("Unexpected preparation completion")),
);

export const emptyDinner = GetDinnerDay.toLayer(({ date }) =>
  Effect.succeed({ date, version: null, dinner: null }),
);

export const noWeather = Layer.merge(
  GetWeatherSettings.toLayer(() =>
    Effect.succeed({ version: 0, unit: "celsius", location: null, canConfigure: false }),
  ),
  GetWeather.toLayer(() => Effect.die("Forecast requested with weather off")),
);

export function allDay(id: string, from: string, to: string): Occurrence {
  const start = DateValue.make({ value: from });
  const end = DateValue.make({ value: to });
  const event = Event.make({ uid: id, calendarId: "family", title: id, start, end });

  return { id, uid: id, recurrenceId: start, start, end, event, overridden: false };
}

export function timed(id: string, startInstant: string, endInstant: string, calendarId = "family") {
  const start = UtcValue.make({ value: startInstant });
  const end = UtcValue.make({ value: endInstant });
  const event = Event.make({ uid: id, calendarId, title: id, start, end });

  return {
    id,
    uid: id,
    recurrenceId: start,
    start,
    end,
    event,
    overridden: false,
    startInstant,
    endInstant,
  };
}
