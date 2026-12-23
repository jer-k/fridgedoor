import { Occurrence, TimeValue, TimeZone } from "@fridgedoor/calendar/model";
import { OccurrenceQuery, StoredCalendar, StoredEvent } from "@fridgedoor/domain/calendar";
import { Id, Version } from "@fridgedoor/domain/shared";
import { Effect, Layer, Schema } from "effect";
import { Query } from "effect/ui";
import {
  LoadSeriesValidator,
  SeriesValidationUnavailable,
} from "../calendar/load-series-validator.ts";
import { CalendarApi } from "../services/api.ts";
import {
  permanentReadError,
  readFailureKind,
  readFailureKindFields,
  retryFailedRead,
} from "./retry-failed-read.ts";

export class CalendarReadFailed extends Schema.TaggedError<
  CalendarReadFailed,
  { readonly brand: unique symbol }
>()("CalendarReadFailed", {
  ...readFailureKindFields,
  permanent: Schema.optionalKey(Schema.Boolean),
}) {}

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

/** An omitted filter allows every ID in that scope. An empty filter selects none. */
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

/** Load the master and all exceptions before offering to edit an occurrence. */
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

export const CheckedSeriesOccurrence = Schema.Struct({
  version: Version,
  timeZone: TimeZone,
  occurrence: Occurrence,
});

/** Validate the selected slot against one pinned stored series snapshot. */
export class CheckSeriesOccurrence extends Query.Service<CheckSeriesOccurrence>()(
  "calendar/CheckSeriesOccurrence",
  {
    args: { stored: StoredEvent, recurrenceId: TimeValue, timeZone: TimeZone },
    success: Schema.NullOr(CheckedSeriesOccurrence),
    error: SeriesValidationUnavailable,
    staleTime: "Infinity",
  },
) {
  static readonly layerNoDeps = this.toLayer(
    Effect.map(
      LoadSeriesValidator,
      (load) =>
        ({ stored, recurrenceId, timeZone }) =>
          Effect.map(load, ({ seriesOccurrence }) => {
            const occurrence = seriesOccurrence(stored, recurrenceId, timeZone);

            return occurrence === undefined
              ? null
              : { version: stored.version, timeZone, occurrence };
          }),
    ),
  );

  static readonly layer = this.layerNoDeps.pipe(Layer.provide(LoadSeriesValidator.layer));
}
