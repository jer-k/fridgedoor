import { StoredEvent } from "@fridgedoor/domain/calendar";
import { Id } from "@fridgedoor/domain/shared";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { CalendarApi } from "#api/services/api";
import {
  permanentReadError,
  readFailureKind,
  retryFailedRead,
} from "#api/queries/retry-failed-read";
import { CalendarReadFailed } from "./calendar-read-failed.ts";

export class GetStoredEvent extends Query.Service<GetStoredEvent>()("calendar/GetStoredEvent", {
  args: { calendarId: Id, uid: Id },
  success: StoredEvent,
  error: CalendarReadFailed,
  staleTime: 0,
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      CalendarApi,
      (api) => (params) =>
        api.events.get({ params }).pipe(
          Effect.timeout("30 seconds"),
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
