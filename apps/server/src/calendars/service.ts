import { cancelOccurrence } from "@fridgedoor/calendar";
import { recurrenceKey } from "@fridgedoor/calendar/model";
import { CalendarStore } from "@fridgedoor/calendar/sql";
import {
  type CalendarUpdate,
  type EventReplacement,
  type CalendarWrite,
  InvalidCalendarRequest,
  isEditableEvent,
  isEditableSeries,
  isLocalEditCalendar,
  type LocalEventRemoval,
  ReadOnlyCalendar,
} from "@fridgedoor/domain/calendar";
import { Conflict } from "@fridgedoor/domain/shared";
import { Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { DeparturePreparationStore } from "../departure-preparation/store.ts";
import { CalDavCalendars } from "../feeds/caldav-calendars.ts";
import {
  mapCalDavCalendarErrors,
  mapGoogleCalendarErrors,
  mapStoreErrors,
  mapSubscriptionErrors,
  requireSameId,
} from "./errors.ts";
import { GoogleCalendars } from "../feeds/google-calendars.ts";
import { previewCalendarId } from "../preview-calendar.ts";
import { HouseholdCalendarStore } from "./store.ts";
import { IcsSubscriptions } from "../feeds/ics-subscriptions.ts";
import { SyncScheduler } from "../feeds/sync-scheduler.ts";

const sourceNames = { ics: "ICS", google: "Google", caldav: "CalDAV" } as const;

const makeCalendarService = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const store = yield* CalendarStore;
  const householdCalendars = yield* HouseholdCalendarStore;
  const preparation = yield* DeparturePreparationStore;
  const subscriptions = yield* IcsSubscriptions;
  const google = yield* GoogleCalendars;
  const caldav = yield* CalDavCalendars;
  const scheduler = yield* SyncScheduler;

  const requireMutableCalendar = Effect.fnUntraced(function* (id: string) {
    if (id !== previewCalendarId) return;

    const calendar = yield* householdCalendars.get(id);

    if (calendar.source === "google" && !calendar.google) {
      return yield* new InvalidCalendarRequest({ message: "The Preview snapshot is read-only." });
    }
  });

  const createCalendar = (payload: typeof CalendarWrite.Type) => {
    if (payload.source === "ics") return subscriptions.save(payload).pipe(mapSubscriptionErrors);

    if (payload.source === "google") return google.save(payload).pipe(mapGoogleCalendarErrors);

    if (payload.source === "caldav") return caldav.save(payload).pipe(mapCalDavCalendarErrors);

    return sql
      .withTransaction(
        Effect.gen(function* () {
          const { value, source, ownerId } = payload;
          const calendar = yield* store.createCalendar(value);
          yield* householdCalendars.setOwner(value.id, ownerId, source);

          return { ...calendar, source, ownerId };
        }),
      )
      .pipe(mapStoreErrors);
  };

  const updateCalendar = Effect.fn("CalendarService.updateCalendar")(function* (
    calendarId: string,
    payload: typeof CalendarUpdate.Type,
  ) {
    const { value, source, ownerId, version } = payload;
    yield* requireSameId(value.id, calendarId);
    yield* requireMutableCalendar(calendarId).pipe(mapStoreErrors);

    if (source === "ics")
      return yield* subscriptions.save(payload, version).pipe(mapSubscriptionErrors);

    if (source === "google")
      return yield* google.save(payload, version).pipe(mapGoogleCalendarErrors);

    if (source === "caldav")
      return yield* caldav.save(payload, version).pipe(mapCalDavCalendarErrors);

    return yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const current = yield* householdCalendars.get(value.id);

          if (current.source !== "local") {
            return yield* new InvalidCalendarRequest({
              message: `Calendar source cannot be changed from ${sourceNames[current.source]}`,
            });
          }

          const calendar = yield* store.updateCalendar(value, version);
          yield* householdCalendars.setOwner(value.id, ownerId, source);

          return { ...calendar, source, ownerId };
        }),
      )
      .pipe(mapStoreErrors);
  });

  const removeCalendar = (calendarId: string, version: string) =>
    sql
      .withTransaction(
        Effect.gen(function* () {
          yield* requireMutableCalendar(calendarId);
          yield* store.deleteCalendar(calendarId, version);
          yield* householdCalendars.removeOwner(calendarId);
          yield* sql.afterCommit(scheduler.reschedule);
        }),
      )
      .pipe(scheduler.withPermit(calendarId), mapStoreErrors);

  const refreshCalendar = Effect.fn("CalendarService.refreshCalendar")(function* (
    calendarId: string,
  ) {
    yield* requireMutableCalendar(calendarId).pipe(mapStoreErrors);
    const current = yield* householdCalendars.get(calendarId).pipe(mapStoreErrors);

    if (current.source === "google")
      return yield* google.refresh(calendarId).pipe(mapGoogleCalendarErrors);

    if (current.source === "caldav")
      return yield* caldav.refresh(calendarId).pipe(mapCalDavCalendarErrors);

    return yield* subscriptions.refresh(calendarId).pipe(mapSubscriptionErrors);
  });

  const replaceEvent = (
    params: { readonly calendarId: string; readonly uid: string },
    payload: typeof EventReplacement.Type,
  ) =>
    householdCalendars.writeEvents(
      params.calendarId,
      Effect.gen(function* () {
        yield* requireSameId(payload.value.event.calendarId, params.calendarId);
        yield* requireSameId(payload.value.event.uid, params.uid);

        if (payload.reviewedPreparationVersion !== undefined) {
          yield* preparation.requireReviewedVersion(params, payload.reviewedPreparationVersion);
        }

        return yield* store.updateEvent(payload.value, payload.version).pipe(mapStoreErrors);
      }),
    );

  const removeLocalEvent = (
    calendarId: string,
    uid: string,
    payload: typeof LocalEventRemoval.Type,
  ) =>
    householdCalendars.writeEvents(
      calendarId,
      Effect.gen(function* () {
        const calendar = yield* householdCalendars.get(calendarId).pipe(mapStoreErrors);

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
          const allowed = scope === "one-off" ? isEditableEvent(stored) : isEditableSeries(stored);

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
    );

  return {
    createCalendar,
    updateCalendar,
    removeCalendar,
    refreshCalendar,
    replaceEvent,
    removeLocalEvent,
  };
});

/**
 * Calendar lifecycle rules shared by every client. It routes feed-backed calendars to their sync
 * service, keeps calendar rows, ownership and polling consistent in one transaction, and decides
 * which local events may be removed or cancelled. Failures are API errors.
 */
export class CalendarService extends Context.Service<
  CalendarService,
  Effect.Success<typeof makeCalendarService>
>()("@fridgedoor/server/CalendarService") {
  static readonly layer = Layer.effect(this, makeCalendarService);
}
