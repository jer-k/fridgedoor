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
import { CalDavCalendars } from "./caldav-calendars.ts";
import { mapStoreErrors, mapSubscriptionErrors, requireSameId } from "./calendar-errors.ts";
import { CalendarService } from "./calendar-service.ts";
import { CalendarTravel } from "./calendar-travel.ts";
import { GoogleCalendars } from "./google-calendars.ts";
import { Household } from "./household.ts";
import { IcsByteLimit, IcsSubscriptions } from "./ics-subscriptions.ts";

export const MembersHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "members",
  Effect.fn(function* (handlers) {
    const household = yield* Household;

    return handlers
      .handle("list", () => household.listMembers())
      .handle("get", ({ params }) => household.getMember(params.memberId))
      .handle("create", ({ payload }) => household.createMember(payload.id, payload))
      .handle("update", ({ params, payload }) =>
        household.updateMember(params.memberId, payload, payload.version),
      )
      .handle("remove", ({ params, query }) =>
        household.deleteMember(params.memberId, query.version),
      );
  }),
);

export const IcsFeedAliasesHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "icsFeedAliases",
  Effect.fn(function* (handlers) {
    const { listAliases, subscribeAlias } = yield* IcsSubscriptions;

    return handlers
      .handle("list", listAliases)
      .handle("subscribe", ({ params, payload }) =>
        subscribeAlias(params.aliasId, payload).pipe(mapSubscriptionErrors),
      );
  }),
);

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

export const GoogleHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "google",
  Effect.fn(function* (handlers) {
    const google = yield* GoogleCalendars;

    return handlers
      .handle("status", () => Effect.succeed(google.status()))
      .handle("listAccounts", () => google.listAccounts())
      .handle("connect", ({ payload }) => google.connect(payload.refreshToken))
      .handle("disconnect", ({ params }) =>
        google
          .disconnect(params.accountId)
          .pipe(Effect.catchTag("NotFound", ({ id }) => new NotFound({ id }))),
      )
      .handle("listCalendars", ({ params }) =>
        google
          .listCalendars(params.accountId)
          .pipe(Effect.catchTag("NotFound", ({ id }) => new NotFound({ id }))),
      )
      .handle("startAuthorization", ({ payload }) => google.startAuthorization(payload.loginHint))
      .handle("completeAuthorization", ({ query }) => google.completeAuthorization(query));
  }),
);

export const CalDavHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "caldav",
  Effect.fn(function* (handlers) {
    const caldav = yield* CalDavCalendars;

    return handlers
      .handle("listAccounts", () => caldav.listAccounts())
      .handle("connect", ({ payload }) => caldav.connect(payload))
      .handle("disconnect", ({ params }) =>
        caldav.disconnect(params.accountId).pipe(Effect.mapError(({ id }) => new NotFound({ id }))),
      )
      .handle("listCalendars", ({ params }) =>
        caldav
          .listCalendars(params.accountId)
          .pipe(Effect.catchTag("NotFound", ({ id }) => new NotFound({ id }))),
      );
  }),
);
