import { StoredCalendar } from "@fridgedoor/domain/calendar";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { CalendarApi } from "#api/services/api";
import { readFailureKind, retryFailedRead } from "#api/queries/retry-failed-read";
import { CalendarReadFailed } from "./calendar-read-failed.ts";

export class ListCalendars extends Query.Service<ListCalendars>()("calendar/ListCalendars", {
  success: Schema.Array(StoredCalendar),
  error: CalendarReadFailed,
  staleTime: "30 seconds",
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      CalendarApi,
      (api) => () =>
        api.calendars.list().pipe(
          Effect.timeout("30 seconds"),
          Effect.mapError((error) => new CalendarReadFailed(readFailureKind(error))),
        ),
    ),
  );
}
