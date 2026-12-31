import { Departure, OccurrenceQuery } from "@fridgedoor/domain/calendar";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { CalendarApi } from "#api/services/api";
import { CalendarReadFailed } from "./calendar-read-failed.ts";
import {
  permanentReadError,
  readFailureKind,
  retryFailedRead,
} from "#api/queries/retry-failed-read";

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
