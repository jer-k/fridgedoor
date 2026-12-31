import { Occurrence } from "@fridgedoor/calendar/model";
import { OccurrenceQuery } from "@fridgedoor/domain/calendar";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { CalendarApi } from "#api/services/api";
import {
  permanentReadError,
  readFailureKind,
  retryFailedRead,
} from "#api/queries/retry-failed-read";
import { CalendarReadFailed } from "./calendar-read-failed.ts";

export class ListEventOccurrences extends Query.Service<ListEventOccurrences>()(
  "calendar/ListEventOccurrences",
  {
    args: OccurrenceQuery,
    success: Schema.Array(Occurrence),
    error: CalendarReadFailed,
    staleTime: "30 seconds",
    refetchInterval: retryFailedRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(CalendarApi, (api) => (query) => {
      if (query.calendars?.length === 0 || query.members?.length === 0) return Effect.succeed([]);

      return api.events.occurrences({ query }).pipe(
        Effect.timeout("30 seconds"),
        Effect.mapError(
          (error) =>
            new CalendarReadFailed({
              ...readFailureKind(error),
              permanent: permanentReadError(error),
            }),
        ),
      );
    }),
  );
}
