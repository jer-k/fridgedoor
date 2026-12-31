import { EventTravel } from "@fridgedoor/domain/calendar";
import { Id } from "@fridgedoor/domain/shared";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { CalendarApi } from "#api/services/api";
import { CalendarReadFailed } from "./calendar-read-failed.ts";
import {
  permanentReadError,
  readFailureKind,
  retryFailedRead,
} from "#api/queries/retry-failed-read";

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
          Effect.timeout("4 seconds"),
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
