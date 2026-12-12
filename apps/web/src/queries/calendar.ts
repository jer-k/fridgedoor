import { Occurrence } from "@fridgedoor/calendar/model";
import { Id, OccurrenceQuery, StoredCalendar, StoredEvent } from "@fridgedoor/domain/calendar";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { Api } from "../services/api.ts";

export class CalendarReadFailed extends Schema.TaggedError<
  CalendarReadFailed,
  { readonly brand: unique symbol }
>()("CalendarReadFailed", {}) {}

export class ListCalendars extends Query.Service<ListCalendars>()("calendar/ListCalendars", {
  success: Schema.Array(StoredCalendar),
  error: CalendarReadFailed,
  staleTime: "30 seconds",
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Api,
      (api) => () => api.calendars.list().pipe(Effect.mapError(() => new CalendarReadFailed())),
    ),
  );
}

/** An omitted filter allows every ID in that scope. An empty filter selects none. */
export class ListEventOccurrences extends Query.Service<ListEventOccurrences>()(
  "calendar/ListEventOccurrences",
  {
    args: OccurrenceQuery,
    success: Schema.Array(Occurrence),
    error: CalendarReadFailed,
    staleTime: "30 seconds",
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(Api, (api) => (query) => {
      if (query.calendars?.length === 0 || query.members?.length === 0) return Effect.succeed([]);

      return api.events
        .occurrences({ query })
        .pipe(Effect.mapError(() => new CalendarReadFailed()));
    }),
  );
}

/** Load the master and all exceptions before offering to edit an occurrence. */
export class GetStoredEvent extends Query.Service<GetStoredEvent>()("calendar/GetStoredEvent", {
  args: { calendarId: Id, uid: Id },
  success: StoredEvent,
  error: CalendarReadFailed,
  staleTime: 0,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Api,
      (api) => (params) =>
        api.events.get({ params }).pipe(Effect.mapError(() => new CalendarReadFailed())),
    ),
  );
}
