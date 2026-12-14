import { CalendarStore } from "@fridgedoor/calendar/sql";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import {
  CalendarFeedUnavailable,
  IcsUploadTooLarge,
  InvalidCalendarRequest,
} from "@fridgedoor/domain/calendar";
import { NotFound } from "@fridgedoor/domain/shared";
import { ByteSize, Effect, Predicate } from "effect";
import { HttpIncomingMessage, HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { mapStoreErrors, requireSameId } from "./errors.ts";
import { CalendarService } from "./service.ts";
import { CalendarTravel } from "../travel/service.ts";
import { Household } from "./household.ts";
import { IcsByteLimit } from "../feeds/ics-subscriptions.ts";

export const CalendarsHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "calendars",
  Effect.fn(function* (handlers) {
    const store = yield* CalendarStore;
    const household = yield* Household;
    const calendars = yield* CalendarService;
    const uploadLimit = yield* IcsByteLimit;
    const maxBodySize = ByteSize.bytes(uploadLimit);

    return handlers
      .handle("list", () => household.listCalendars())
      .handle("get", ({ params: { calendarId } }) =>
        household.getCalendar(calendarId).pipe(mapStoreErrors),
      )
      .handle("create", ({ payload }) => calendars.createCalendar(payload))
      .handle("update", ({ params, payload }) =>
        calendars.updateCalendar(params.calendarId, payload),
      )
      .handle("remove", ({ params: { calendarId }, query: { version } }) =>
        calendars.removeCalendar(calendarId, version),
      )
      .handle("refresh", ({ params: { calendarId } }) => calendars.refreshCalendar(calendarId))
      .handleRaw("importIcs", ({ params, request, query }) =>
        Effect.gen(function* () {
          const [contentType] = request.headers["content-type"]?.split(";", 1) ?? [];

          if (contentType?.trim().toLowerCase() !== "text/calendar") {
            return HttpServerResponse.text("Expected text/calendar", { status: 415 });
          }

          if (Number(request.headers["content-length"]) > uploadLimit) {
            return yield* new IcsUploadTooLarge({ limit: uploadLimit });
          }

          const text = yield* request.text.pipe(
            Effect.provideService(HttpIncomingMessage.MaxBodySize, maxBodySize),
            Effect.mapError(({ reason }) =>
              Predicate.isTagged(reason, "RequestParseError") && reason.reason === "BodyTooLarge"
                ? new IcsUploadTooLarge({ limit: uploadLimit })
                : new InvalidCalendarRequest({ message: "Could not read the ICS upload" }),
            ),
          );

          return yield* household.writeEvents(
            params.calendarId,
            store.importIcs(params.calendarId, query.version, text).pipe(mapStoreErrors),
          );
        }),
      )
      .handle("exportIcs", ({ params }) =>
        store
          .exportIcs(params.calendarId)
          .pipe(
            Effect.mapError((error) =>
              Predicate.isTagged(error, "NotFound")
                ? new NotFound({ id: error.id })
                : new CalendarFeedUnavailable(),
            ),
          ),
      );
  }),
);

export const EventsHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "events",
  Effect.fn(function* (handlers) {
    const store = yield* CalendarStore;
    const household = yield* Household;
    const calendars = yield* CalendarService;
    const travel = yield* CalendarTravel;

    return handlers
      .handle("list", ({ params }) => store.listEvents(params.calendarId).pipe(mapStoreErrors))
      .handle("get", ({ params }) =>
        store.getEvent(params.calendarId, params.uid).pipe(mapStoreErrors),
      )
      .handle("create", ({ params, payload }) =>
        household.writeEvents(
          params.calendarId,
          Effect.gen(function* () {
            yield* requireSameId(payload.event.calendarId, params.calendarId);

            return yield* store.createEvent(payload).pipe(mapStoreErrors);
          }),
        ),
      )
      .handle("update", ({ params, payload }) =>
        household.writeEvents(
          params.calendarId,
          Effect.gen(function* () {
            yield* requireSameId(payload.value.event.calendarId, params.calendarId);
            yield* requireSameId(payload.value.event.uid, params.uid);

            return yield* store.updateEvent(payload.value, payload.version).pipe(mapStoreErrors);
          }),
        ),
      )
      .handle("remove", ({ params, query }) =>
        household.writeEvents(
          params.calendarId,
          store.deleteEvent(params.calendarId, params.uid, query.version).pipe(mapStoreErrors),
        ),
      )
      .handle("removeLocal", ({ params: { calendarId, uid }, payload }) =>
        calendars.removeLocalEvent(calendarId, uid, payload),
      )
      .handle("edit", ({ params, payload }) => {
        const { edit, timeZone, version } = payload;

        const command =
          edit.scope === "this"
            ? edit.patch === null
              ? { scope: "cancel" as const, recurrenceId: edit.recurrenceId }
              : { ...edit, patch: edit.patch }
            : edit;

        return household.writeEvents(
          params.calendarId,
          store
            .editSeries(params.calendarId, params.uid, version, timeZone, command)
            .pipe(mapStoreErrors),
        );
      })
      .handle("getTravel", ({ params }) =>
        travel.get(params).pipe(Effect.catchTag("SqlError", Effect.die)),
      )
      .handle("setTravel", ({ params, payload }) =>
        travel.set(params, payload).pipe(Effect.catchTag("SqlError", Effect.die)),
      )
      .handle("occurrences", ({ query }) => {
        const { calendars, members, from, to, timeZone } = query;

        const scope =
          members === undefined ? calendars : household.calendarsFor(members, calendars);

        return store.occurrences({ from, to, timeZone }, scope).pipe(mapStoreErrors);
      })
      .handle("departures", ({ query }) => {
        const { calendars, members } = query;

        const scope =
          members === undefined ? calendars : household.calendarsFor(members, calendars);

        return travel.departures(query, scope).pipe(mapStoreErrors);
      });
  }),
);
