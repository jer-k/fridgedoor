import { AdminForbidden } from "@fridgedoor/domain/admin";
import { AdminConfiguration } from "../admin/access.ts";
import { CalendarStore } from "@fridgedoor/calendar/sql";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import {
  CalendarFeedUnavailable,
  IcsUploadTooLarge,
  InvalidCalendarRequest,
} from "@fridgedoor/domain/calendar";
import { DatabaseUnavailable, NotFound } from "@fridgedoor/domain/shared";
import { ByteSize, Effect, Predicate } from "effect";
import { HttpIncomingMessage, HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { GoogleCalendars } from "../feeds/google-calendars.ts";
import { mapGoogleWriteErrors, mapStoreErrors, requireSameId } from "./errors.ts";
import { CalendarService } from "./service.ts";
import { TravelService } from "../travel/service.ts";
import { HouseholdCalendarStore } from "./store.ts";
import { IcsByteLimit } from "../feeds/ics-subscriptions.ts";

export const CalendarsHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "calendars",
  Effect.fn(function* (handlers) {
    const store = yield* CalendarStore;
    const householdCalendars = yield* HouseholdCalendarStore;
    const calendars = yield* CalendarService;
    const google = yield* GoogleCalendars;
    const admin = yield* AdminConfiguration;
    const uploadLimit = yield* IcsByteLimit;
    const maxBodySize = ByteSize.bytes(uploadLimit);

    return handlers
      .handle("list", () => householdCalendars.list())
      .handle("get", ({ params: { calendarId } }) =>
        householdCalendars.get(calendarId).pipe(mapStoreErrors),
      )
      .handle("create", ({ payload }) => calendars.createCalendar(payload))
      .handle("update", ({ params, payload }) =>
        calendars.updateCalendar(params.calendarId, payload),
      )
      .handle("remove", ({ params: { calendarId }, query: { version } }) =>
        calendars.removeCalendar(calendarId, version),
      )
      .handle("refresh", ({ params: { calendarId } }) => calendars.refreshCalendar(calendarId))
      .handle("setGoogleWrites", ({ params, payload }) =>
        admin.mode === "protected"
          ? google.setWrites(params.calendarId, payload).pipe(mapGoogleWriteErrors)
          : Effect.fail(new AdminForbidden()),
      )
      .handle("createGoogleEvent", ({ params, payload }) =>
        google.writeEvent(params.calendarId, payload).pipe(mapGoogleWriteErrors),
      )
      .handle("updateGoogleEvent", ({ params, payload }) =>
        google
          .writeEvent(params.calendarId, { ...payload, uid: params.uid })
          .pipe(mapGoogleWriteErrors),
      )
      .handle("deleteGoogleEvent", ({ params, query }) =>
        google
          .deleteEvent(params.calendarId, { ...query, uid: params.uid })
          .pipe(mapGoogleWriteErrors),
      )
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

          return yield* householdCalendars.writeEvents(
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
    const householdCalendars = yield* HouseholdCalendarStore;
    const calendars = yield* CalendarService;
    const travel = yield* TravelService;

    return handlers
      .handle("list", ({ params }) => store.listEvents(params.calendarId).pipe(mapStoreErrors))
      .handle("get", ({ params }) =>
        store.getEvent(params.calendarId, params.uid).pipe(mapStoreErrors),
      )
      .handle("create", ({ params, payload }) =>
        householdCalendars.writeEvents(
          params.calendarId,
          Effect.gen(function* () {
            yield* requireSameId(payload.event.calendarId, params.calendarId);

            return yield* store.createEvent(payload).pipe(mapStoreErrors);
          }),
        ),
      )
      .handle("update", ({ params, payload }) => calendars.replaceEvent(params, payload))
      .handle("remove", ({ params, query }) =>
        householdCalendars.writeEvents(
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

        return householdCalendars.writeEvents(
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
      .handle("getReminderException", ({ params }) =>
        travel.getReminderException(params).pipe(
          Effect.timeout("5 seconds"),
          Effect.catchTags({
            SqlError: () => Effect.fail(new DatabaseUnavailable()),
            TimeoutError: () => Effect.fail(new DatabaseUnavailable()),
          }),
        ),
      )
      .handle("setReminderException", ({ params, payload }) =>
        travel.setReminderException(params, payload).pipe(
          Effect.timeout("5 seconds"),
          Effect.catchTags({
            SqlError: () => Effect.fail(new DatabaseUnavailable()),
            TimeoutError: () => Effect.fail(new DatabaseUnavailable()),
          }),
        ),
      )
      .handle("occurrences", ({ query }) => {
        const { calendars, members, from, to, timeZone } = query;

        const scope =
          members === undefined ? calendars : householdCalendars.calendarsFor(members, calendars);

        return store.occurrences({ from, to, timeZone }, scope).pipe(mapStoreErrors);
      })
      .handle("departures", ({ query }) => {
        const { calendars, members } = query;

        const scope =
          members === undefined ? calendars : householdCalendars.calendarsFor(members, calendars);

        return travel.departures(query, scope).pipe(mapStoreErrors);
      });
  }),
);
