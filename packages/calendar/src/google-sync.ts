import { Clock, Effect, Predicate, Schema } from "effect";
import { GoogleCalendarError, listEventChanges, unreadable } from "./google-api.ts";
import type { GoogleApiOptions, GoogleEventChanges } from "./google-api.ts";
import { GoogleChange, mapGoogleEvent } from "./google-events.ts";
import { TimeZone } from "./model.ts";
import { CalendarStore } from "./sql/index.ts";
import type { RemoteItem, SyncState } from "./sql/index.ts";

/** The outcome of a successful sync. Skipped items are reported by Google event ID, or null when the ID is missing or invalid. */
export interface GoogleSyncResult {
  readonly changed: boolean;
  readonly full: boolean;
  readonly skipped: ReadonlyArray<string | null>;
  readonly state: SyncState;
}

const storageError = () =>
  new GoogleCalendarError({ kind: "storage", message: "Could not store the Google sync result" });

const isTimeZone = Schema.is(TimeZone);

/** Fetch every change since the stored sync token, falling back to a full listing when there is no token or Google answers 410. */
export const fetchGoogleChanges = Effect.fn(function* (
  googleCalendarId: string,
  syncToken: string | null,
  options: GoogleApiOptions,
) {
  if (syncToken !== null) {
    const changes = yield* listEventChanges(googleCalendarId, syncToken, options);

    if (changes !== "expired") return changes;
  }

  const full = yield* listEventChanges(googleCalendarId, undefined, options);

  if (full === "expired") return yield* unreadable();

  return full;
});

/**
 * Apply fetched changes in one transaction and store the new sync token with them.
 * A full listing replaces every mirrored event, so a 410 resync also removes events deleted while the token was stale.
 */
export const applyGoogleChanges = Effect.fn(function* (
  calendarId: string,
  calendarVersion: string,
  previousStateVersion: string | null,
  changes: GoogleEventChanges,
) {
  const store = yield* CalendarStore;
  const calendar = yield* store.getCalendar(calendarId);
  const time = yield* Clock.currentTimeMillis;

  const timeZone =
    changes.timeZone !== undefined && isTimeZone(changes.timeZone)
      ? changes.timeZone
      : calendar.value.timeZone;

  const upserts: RemoteItem[] = [];
  const removals: string[] = [];
  const unmapped: string[] = [];

  for (const event of changes.events) {
    GoogleChange.$match(mapGoogleEvent(event, { calendarId, timeZone }), {
      Upsert: ({ item }) => upserts.push(item),
      Remove: ({ id }) => removals.push(id),
      Skip: ({ id }) => unmapped.push(id),
    });
  }

  const result = yield* store
    .applyRemoteChanges(
      calendarId,
      calendarVersion,
      previousStateVersion,
      {
        cursor: changes.nextSyncToken,
        etag: null,
        lastSyncAt: new Date(time).toISOString(),
        lastError: null,
        failureCount: 0,
      },
      { replace: changes.full, upserts, removals },
    )
    .pipe(
      Effect.catchIf(
        (error) =>
          !Predicate.isTagged(error, "SqlError") &&
          !Predicate.isTagged(error, "NotFound") &&
          !Predicate.isTagged(error, "StaleWrite"),
        storageError,
      ),
    );

  return {
    changed: result.changed,
    full: changes.full,
    skipped: [...changes.skipped, ...unmapped, ...result.skipped],
    state: result.state,
  } satisfies GoogleSyncResult;
});

/** Fetch changes and return the effect that commits them or records a sync failure. */
export const prepareGoogleSync = Effect.fn(function* (
  calendarId: string,
  googleCalendarId: string,
  options: GoogleApiOptions = {},
) {
  const store = yield* CalendarStore;
  const calendar = yield* store.getCalendar(calendarId);
  const previous = yield* store.getSyncState(calendarId);
  const old = previous?.value;

  const fetched = yield* fetchGoogleChanges(googleCalendarId, old?.cursor ?? null, options).pipe(
    Effect.result,
  );

  return Effect.fromResult(fetched).pipe(
    Effect.flatMap((changes) =>
      applyGoogleChanges(calendarId, calendar.version, previous?.version ?? null, changes),
    ),
    Effect.tapError((error) => {
      if (!Predicate.isTagged(error, "GoogleCalendarError")) return Effect.void;

      return store
        .applyRemoteChanges(calendarId, calendar.version, previous?.version ?? null, {
          cursor: old?.cursor ?? null,
          etag: null,
          lastSyncAt: old?.lastSyncAt ?? null,
          lastError: error.message,
          failureCount: Math.min((old?.failureCount ?? 0) + 1, 2_147_483_647),
        })
        .pipe(
          Effect.catchTags({
            IcsError: storageError,
            RecurrenceError: storageError,
            SchemaError: storageError,
          }),
        );
    }),
  );
});

/**
 * Synchronize one Google calendar into an existing local calendar.
 * The first sync lists every event. Later syncs use the stored `nextSyncToken`, which is saved only with the last page's changes.
 * A failure keeps the events and token and records a URL- and secret-free error with an incremented failure count.
 * Supply `GoogleAccessToken` and an `HttpClient`.
 */
export const syncGoogleCalendar = (...args: Parameters<typeof prepareGoogleSync>) =>
  prepareGoogleSync(...args).pipe(Effect.flatten);
