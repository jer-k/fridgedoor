import { Departure, EventTravel, Id, OccurrenceQuery } from "@fridgedoor/domain/calendar";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { Api } from "../services/api.ts";
import { CalendarReadFailed } from "./calendar.ts";

export class GetEventTravel extends Query.Service<GetEventTravel>()("calendar/GetEventTravel", {
  args: { calendarId: Id, uid: Id },
  success: EventTravel,
  error: CalendarReadFailed,
  staleTime: 0,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Api,
      (api) => (params) =>
        api.events.getTravel({ params }).pipe(
          Effect.timeout("6 seconds"),
          Effect.mapError(() => new CalendarReadFailed()),
        ),
    ),
  );
}

export class ListDepartures extends Query.Service<ListDepartures>()("calendar/ListDepartures", {
  args: OccurrenceQuery,
  success: Schema.Array(Departure),
  error: CalendarReadFailed,
  staleTime: 0,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Api,
      (api) => (query) =>
        api.events.departures({ query }).pipe(
          Effect.timeout("6 seconds"),
          Effect.mapError(() => new CalendarReadFailed()),
        ),
    ),
  );
}
