import { EventReminderException } from "@fridgedoor/domain/calendar";
import { Id } from "@fridgedoor/domain/shared";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { CalendarApi } from "#api/services/api";
import { CalendarReadFailed } from "#calendars/queries/calendar-read-failed";
import { permanentReadError, retryFailedRead } from "#api/queries/retry-failed-read";

export class GetEventReminderException extends Query.Service<GetEventReminderException>()(
  "calendar/GetEventReminderException",
  {
    args: { calendarId: Id, uid: Id },
    success: EventReminderException,
    error: CalendarReadFailed,
    staleTime: 0,
    refetchInterval: retryFailedRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      CalendarApi,
      (api) => (params) =>
        api.events.getReminderException({ params }).pipe(
          Effect.timeout("5 seconds"),
          Effect.mapError(
            (error) => new CalendarReadFailed({ permanent: permanentReadError(error) }),
          ),
        ),
    ),
  );
}
