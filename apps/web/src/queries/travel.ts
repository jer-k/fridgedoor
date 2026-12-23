import { Departure, EventTravel, OccurrenceQuery } from "@fridgedoor/domain/calendar";
import { Id } from "@fridgedoor/domain/shared";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { CalendarApi } from "../services/api.ts";
import { CalendarReadFailed } from "./calendar.ts";
import { permanentReadError, readFailureKind, retryFailedRead } from "./retry-failed-read.ts";

export class GetEventTravel extends Query.Service<GetEventTravel>()("calendar/GetEventTravel", {
  args: { calendarId: Id, uid: Id },
  success: EventTravel,
  error: CalendarReadFailed,
  staleTime: 0,
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      CalendarApi,
      (api) => (params) =>
        api.events.getTravel({ params }).pipe(
          Effect.timeout("6 seconds"),
          Effect.mapError(
            (error) =>
              new CalendarReadFailed({
                ...readFailureKind(error),
                permanent: permanentReadError(error),
              }),
          ),
        ),
    ),
  );
}

export class ListDepartures extends Query.Service<ListDepartures>()("calendar/ListDepartures", {
  args: OccurrenceQuery,
  success: Schema.Array(Departure),
  error: CalendarReadFailed,
  staleTime: 0,
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      CalendarApi,
      (api) => (query) =>
        api.events.departures({ query }).pipe(
          Effect.timeout("6 seconds"),
          Effect.mapError(
            (error) =>
              new CalendarReadFailed({
                ...readFailureKind(error),
                permanent: permanentReadError(error),
              }),
          ),
        ),
    ),
  );
}
