import type { CalDavError } from "@fridgedoor/calendar/caldav";
import { cancelOccurrence, type EditError } from "@fridgedoor/calendar";
import type { IcsError } from "@fridgedoor/calendar/ics";
import { recurrenceKey } from "@fridgedoor/calendar/model";
import type { NotFound as StoreNotFound, StaleWrite } from "@fridgedoor/calendar/sql";
import type { IcsFeedError } from "@fridgedoor/calendar/sync";
import type { GoogleCalendarError } from "@fridgedoor/calendar/google";
import { CalendarStore } from "@fridgedoor/calendar/sql";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import {
  CalendarFeedUnavailable,
  Conflict,
  IcsUploadTooLarge,
  InvalidCalendarRequest,
  isEditableEvent,
  isEditableSeries,
  isLocalEditCalendar,
  NotFound,
  ReadOnlyCalendar,
  SubscriptionFeedError,
} from "@fridgedoor/domain/calendar";
import type { GoogleNotConfigured } from "@fridgedoor/domain/google";
import { ByteSize, Effect, Predicate, type Schema } from "effect";
import { HttpIncomingMessage, HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { SqlClient, type SqlError } from "effect/sql";
import { CalDavCalendars } from "./caldav-calendars.ts";
import { CalendarTravel } from "./calendar-travel.ts";
import { GoogleCalendars } from "./google-calendars.ts";
import { Household } from "./household.ts";
import { IcsByteLimit, IcsSubscriptions } from "./ics-subscriptions.ts";
import { SyncScheduler } from "./sync-scheduler.ts";

type StoreError =
  | EditError
  | IcsError
  | StoreNotFound
  | StaleWrite
  | SqlError.SqlError
  | Schema.SchemaError
  | InvalidCalendarRequest
  | NotFound;

type TaggedStoreError<Tag> = Extract<StoreError, { readonly _tag: Tag }>;

const storeErrorHandlers = {
  SqlError: Effect.die,
  SchemaError: ({ message }: TaggedStoreError<"SchemaError">) =>
    new InvalidCalendarRequest({ message }),
  StaleWrite: ({ id }: TaggedStoreError<"StaleWrite">) => new Conflict({ id }),
  NotFound: ({ id }: TaggedStoreError<"NotFound">) => new NotFound({ id }),
  RecurrenceError: ({ message }: TaggedStoreError<"RecurrenceError">) =>
    new InvalidCalendarRequest({ message }),
  InvalidRecurrenceId: () => new InvalidCalendarRequest({ message: "Unknown recurrence ID" }),
  OccurrenceLimitExceeded: ({ limit }: TaggedStoreError<"OccurrenceLimitExceeded">) =>
    new InvalidCalendarRequest({ message: `Occurrence limit exceeded (${limit})` }),
  IcsError: ({ message }: IcsError) => new InvalidCalendarRequest({ message }),
};

const mapStoreErrors = <A, R>(effect: Effect.Effect<A, StoreError, R>) =>
  Effect.catchTags(effect, storeErrorHandlers);

const mapSubscriptionErrors = <A, R>(effect: Effect.Effect<A, StoreError | IcsFeedError, R>) =>
  Effect.catchTags(effect, {
    ...storeErrorHandlers,
    IcsFeedError: ({ kind, message }) =>
      kind === "storage" ? new CalendarFeedUnavailable() : new SubscriptionFeedError({ message }),
  });

const mapGoogleCalendarErrors = <A, R>(
  effect: Effect.Effect<A, StoreError | GoogleCalendarError | GoogleNotConfigured, R>,
) =>
  Effect.catchTags(effect, {
    ...storeErrorHandlers,
    GoogleCalendarError: ({ kind, message }) =>
      kind === "storage" ? new CalendarFeedUnavailable() : new SubscriptionFeedError({ message }),
  });

const mapCalDavCalendarErrors = <A, R>(effect: Effect.Effect<A, StoreError | CalDavError, R>) =>
  Effect.catchTags(effect, {
    ...storeErrorHandlers,
    CalDavError: ({ kind, message }) =>
      kind === "storage" ? new CalendarFeedUnavailable() : new SubscriptionFeedError({ message }),
  });

const requireSameId = (actual: string, expected: string) =>
  actual === expected
    ? Effect.void
    : new InvalidCalendarRequest({ message: "Payload identity must match the path" });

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
    const sql = yield* SqlClient.SqlClient;

    const subscriptions = yield* IcsSubscriptions;
    const google = yield* GoogleCalendars;
    const caldav = yield* CalDavCalendars;
    const scheduler = yield* SyncScheduler;
    const uploadLimit = yield* IcsByteLimit;
    const maxBodySize = ByteSize.bytes(uploadLimit);

    return handlers
      .handle("list", () => household.listCalendars())
      .handle("get", ({ params: { calendarId } }) =>
        household.getCalendar(calendarId).pipe(mapStoreErrors),
      )
      .handle("create", ({ payload }) => {
        if (payload.source === "ics")
          return subscriptions.save(payload).pipe(mapSubscriptionErrors);

        if (payload.source === "google") return google.save(payload).pipe(mapGoogleCalendarErrors);

        if (payload.source === "caldav") return caldav.save(payload).pipe(mapCalDavCalendarErrors);

        return sql
          .withTransaction(
            Effect.gen(function* () {
              const { value, source, ownerId } = payload;
              const calendar = yield* store.createCalendar(value);
              yield* household.setOwner(value.id, ownerId, source);

              return { ...calendar, source, ownerId };
            }),
          )
          .pipe(mapStoreErrors);
      })
      .handle("update", ({ params, payload }) =>
        Effect.gen(function* () {
          const { value, source, ownerId, version } = payload;
          yield* requireSameId(value.id, params.calendarId);

          if (source === "ics")
            return yield* subscriptions.save(payload, version).pipe(mapSubscriptionErrors);

          if (source === "google")
            return yield* google.save(payload, version).pipe(mapGoogleCalendarErrors);

          if (source === "caldav")
            return yield* caldav.save(payload, version).pipe(mapCalDavCalendarErrors);

          return yield* sql
            .withTransaction(
              Effect.gen(function* () {
                const current = yield* household.getCalendar(value.id);

                if (current.source !== "local") {
                  const name = { ics: "ICS", google: "Google", caldav: "CalDAV" }[current.source];

                  return yield* new InvalidCalendarRequest({
                    message: `Calendar source cannot be changed from ${name}`,
                  });
                }

                const calendar = yield* store.updateCalendar(value, version);
                yield* household.setOwner(value.id, ownerId, source);

                return { ...calendar, source, ownerId };
              }),
            )
            .pipe(mapStoreErrors);
        }),
      )
      .handle("remove", ({ params: { calendarId }, query: { version } }) =>
        sql
          .withTransaction(
            Effect.gen(function* () {
              yield* store.deleteCalendar(calendarId, version);
              yield* household.removeOwner(calendarId);
              yield* sql.afterCommit(scheduler.reschedule);
            }),
          )
          .pipe(scheduler.withPermit(calendarId), mapStoreErrors),
      )
      .handle("refresh", ({ params: { calendarId } }) =>
        Effect.gen(function* () {
          const current = yield* household.getCalendar(calendarId).pipe(mapStoreErrors);

          if (current.source === "google")
            return yield* google.refresh(calendarId).pipe(mapGoogleCalendarErrors);

          if (current.source === "caldav")
            return yield* caldav.refresh(calendarId).pipe(mapCalDavCalendarErrors);

          return yield* subscriptions.refresh(calendarId).pipe(mapSubscriptionErrors);
        }),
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
        household.writeEvents(
          calendarId,
          Effect.gen(function* () {
            const calendar = yield* household.getCalendar(calendarId).pipe(mapStoreErrors);

            if (!isLocalEditCalendar(calendar, calendarId)) {
              return yield* new ReadOnlyCalendar({ id: calendarId });
            }

            const stored = yield* store.getEvent(calendarId, uid).pipe(mapStoreErrors);
            const { event, overrides } = stored.value;
            const { scope, version } = payload;

            if (stored.version !== version) return yield* new Conflict({ id: uid });

            yield* requireSameId(event.calendarId, calendarId);
            yield* requireSameId(event.uid, uid);

            if (scope !== "occurrence") {
              const allowed =
                scope === "one-off" ? isEditableEvent(stored) : isEditableSeries(stored);

              if (!allowed) {
                return yield* new InvalidCalendarRequest({
                  message: "Event is ineligible for this removal scope",
                });
              }

              if (scope === "series" && payload.reviewedExceptionCount !== overrides.length) {
                return yield* new InvalidCalendarRequest({
                  message: "Reviewed exception count must match the saved series",
                });
              }

              yield* store.deleteEvent(calendarId, uid, version).pipe(mapStoreErrors);

              return;
            }

            if (!isEditableSeries(stored)) {
              return yield* new InvalidCalendarRequest({
                message: "Series is ineligible for occurrence cancellation",
              });
            }

            const { recurrenceId } = payload;
            const key = recurrenceKey(recurrenceId);
            const previous = overrides.find((entry) => recurrenceKey(entry.recurrenceId) === key);

            if (previous?.cancelled || previous?.patch?.status === "cancelled") {
              return yield* new InvalidCalendarRequest({
                message: "Occurrence is already cancelled",
              });
            }

            const updated = yield* Effect.fromResult(
              cancelOccurrence(event, overrides, recurrenceId, {
                timeZone: calendar.value.timeZone,
              }),
            ).pipe(mapStoreErrors);

            if (
              !updated.overrides.some(
                (entry) => entry.cancelled && recurrenceKey(entry.recurrenceId) === key,
              ) ||
              updated.overrides.length !== overrides.length + (previous === undefined ? 1 : 0)
            ) {
              return yield* new InvalidCalendarRequest({
                message:
                  "Cancellation requires the original recurrence key and must preserve every other exception",
              });
            }

            yield* store.updateEvent(updated, version).pipe(mapStoreErrors);
          }),
        ),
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
      })
      .handle("changes", () => Effect.succeed(store.changes));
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
          .pipe(Effect.catchTag("NotFound", storeErrorHandlers.NotFound)),
      )
      .handle("listCalendars", ({ params }) =>
        google
          .listCalendars(params.accountId)
          .pipe(Effect.catchTag("NotFound", storeErrorHandlers.NotFound)),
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
