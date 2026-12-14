import { CalendarStore, StaleWrite } from "@fridgedoor/calendar/sql";
import {
  IcsFeedError,
  type IcsFeedOptions,
  applyIcsFeed,
  fetchIcsFeed,
  normalizeIcsFeedUrl,
  syncIcsFeed,
} from "@fridgedoor/calendar/sync";
import type { CalendarWrite } from "@fridgedoor/domain/calendar";
import type { IcsFeedAliasSubscription } from "@fridgedoor/domain/ics-feed-aliases";
import { InvalidCalendarRequest, PollIntervalSeconds } from "@fridgedoor/domain/calendar";
import { NotFound } from "@fridgedoor/domain/shared";
import { Config, Context, Effect, Layer, Predicate, Redacted, Result, Schema } from "effect";
import { Hex } from "effect/encoding";
import { HttpClient } from "effect/http";
import { SqlClient } from "effect/sql";
import { CalendarNamespace } from "../database.ts";
import { HouseholdCalendarStore } from "../calendars/store.ts";
import { MemberStore } from "../members/store.ts";
import { IcsFeedPolicy } from "./feed-policy.ts";
import {
  IcsFeedAliases,
  type PrivateIcsFeedAlias,
  icsAliasCalendarId,
  icsAliasIdForCalendar,
  icsAliasReferencePrefix,
  icsAliasUnavailable,
} from "./ics-feed-aliases.ts";
import { subscriptionsTable } from "../migrations/index.ts";
import { SyncScheduler } from "./sync-scheduler.ts";
import { HouseholdChanges } from "../changes/household-changes.ts";

export const IcsByteLimit = Config.schema(
  Schema.Int.check(Schema.isGreaterThan(0)),
  "CALENDAR_ICS_MAX_BYTES",
).pipe(Config.withDefault(10 * 1024 * 1024));

const defaultPollInterval = Config.schema(
  PollIntervalSeconds,
  "CALENDAR_ICS_POLL_INTERVAL_SECONDS",
).pipe(Config.withDefault(900));

export const RequestTimeout = Config.schema(
  Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 120_000 })),
  "CALENDAR_ICS_TIMEOUT_MS",
).pipe(Config.withDefault(20_000));

interface Subscription {
  /** Normalized feed URL or an opaque reference to a provisioned alias. */
  readonly url: string;
  readonly poll_interval_seconds: number;
  readonly enabled: number;
  readonly next_attempt_at: string | null;
}

const storageError = () =>
  new IcsFeedError({ kind: "storage", message: "Could not store the feed sync result" });

const makeSubscriptions = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const http = yield* HttpClient.HttpClient;
  const namespace = yield* CalendarNamespace;
  const store = yield* CalendarStore;
  const { notify } = yield* HouseholdChanges;
  const householdCalendars = yield* HouseholdCalendarStore;
  const memberStore = yield* MemberStore;
  const maxBytes = yield* IcsByteLimit;
  const timeoutMs = yield* RequestTimeout;
  const { withPermit, nextAttempt, register, reschedule } = yield* SyncScheduler;
  const intervalDefault = yield* defaultPollInterval;
  const { checkDestination } = yield* IcsFeedPolicy;
  const aliases = yield* IcsFeedAliases;
  const subscriptions = sql(subscriptionsTable);
  const options: IcsFeedOptions = { maxBytes, timeoutMs, checkDestination };

  const privateOptions = (alias: PrivateIcsFeedAlias) => ({
    ...options,
    privateAddress: { tokens: alias.secretTokens },
  });

  const aliasCalendarIds = JSON.stringify(Array.from(aliases.keys(), icsAliasCalendarId));

  const aliasSchedule =
    aliases.size === 0
      ? sql``
      : sql.onDialectOrElse({
          pg: () =>
            sql`OR calendar_id IN (SELECT value FROM json_array_elements_text(CAST(${aliasCalendarIds} AS json)))`,
          orElse: () => sql`OR calendar_id IN (SELECT value FROM json_each(${aliasCalendarIds}))`,
        });

  const find = Effect.fn(function* (id: string) {
    const [row] = yield* sql<Subscription>`
      SELECT url, poll_interval_seconds, enabled, next_attempt_at
      FROM ${subscriptions} WHERE namespace = ${namespace} AND calendar_id = ${id}
    `;

    return row;
  });

  const write = Effect.fn(function* (
    payload: CalendarWrite,
    expected?: string,
    alias?: { readonly reference: string; readonly feed: PrivateIcsFeedAlias },
  ) {
    const {
      value: { extra: _submittedExtra, ...value },
      ownerId,
    } = payload;

    const id = value.id;
    const current = expected === undefined ? undefined : yield* householdCalendars.get(id);

    if (current !== undefined && current.source !== "ics") {
      return yield* new InvalidCalendarRequest({
        message: "Calendar source cannot be changed to ICS",
      });
    }

    if (current !== undefined && current.version !== expected) {
      return yield* new StaleWrite({ id });
    }

    const extra = current?.value.extra;
    const metadata = extra === undefined ? value : { ...value, extra };
    const previous = expected === undefined ? undefined : yield* find(id);

    if (payload.url !== undefined && previous?.url.startsWith(icsAliasReferencePrefix)) {
      return yield* new InvalidCalendarRequest({
        message: "Change the feed address in the private alias configuration",
      });
    }

    const enabled = payload.enabled ?? (previous === undefined || previous.enabled === 1);

    const interval =
      payload.pollIntervalSeconds ?? previous?.poll_interval_seconds ?? intervalDefault;

    const url =
      alias?.reference ??
      (payload.url === undefined ? previous?.url : yield* normalizeIcsFeedUrl(payload.url));

    if (url === undefined) {
      return yield* new InvalidCalendarRequest({
        message: "An ICS subscription requires a feed URL",
      });
    }

    const feedOptions = alias === undefined ? options : privateOptions(alias.feed);

    const snapshot =
      url === previous?.url
        ? undefined
        : yield* fetchIcsFeed(
            alias === undefined ? url : Redacted.value(alias.feed.url),
            feedOptions,
          ).pipe(Effect.provideService(HttpClient.HttpClient, http));

    return yield* sql.withTransaction(
      Effect.gen(function* () {
        const calendar =
          expected === undefined
            ? yield* store.createCalendar(metadata)
            : yield* store.updateCalendar(metadata, expected);

        yield* householdCalendars.setOwner(id, ownerId, "ics");

        const state = yield* store.getSyncState(id);

        const synced =
          snapshot === undefined
            ? state?.value
            : (yield* applyIcsFeed(id, calendar.version, state, snapshot, feedOptions)).state;

        const settingsChanged =
          snapshot !== undefined ||
          interval !== previous?.poll_interval_seconds ||
          previous.enabled !== Number(enabled);

        const next = !enabled
          ? null
          : settingsChanged
            ? yield* nextAttempt(interval, synced?.failureCount ?? 0)
            : previous.next_attempt_at;

        yield* sql`
        INSERT INTO ${subscriptions} (namespace, calendar_id, url, poll_interval_seconds, enabled, next_attempt_at)
        VALUES (${namespace}, ${id}, ${url}, ${interval}, ${Number(enabled)}, ${next})
        ON CONFLICT (namespace, calendar_id) DO UPDATE SET
          url = excluded.url, poll_interval_seconds = excluded.poll_interval_seconds,
          enabled = excluded.enabled, next_attempt_at = excluded.next_attempt_at
      `;

        yield* sql.afterCommit(reschedule);

        return yield* householdCalendars.get(id);
      }),
    );
  });

  const save = (payload: CalendarWrite, expected?: string) =>
    write(payload, expected).pipe(withPermit(payload.value.id));

  const listAliases = () =>
    Effect.succeed(Array.from(aliases.values(), ({ id, label }) => ({ id, label })));

  const subscribeAlias = Effect.fn(
    function* (aliasId: string, { ownerId, timeZone = "UTC" }: IcsFeedAliasSubscription) {
      const alias = aliases.get(aliasId);

      if (alias === undefined) return yield* new NotFound({ id: aliasId });

      const id = icsAliasCalendarId(aliasId);

      const fingerprint = yield* Effect.promise(() =>
        crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(JSON.stringify([ownerId, timeZone])),
        ),
      );

      const reference = icsAliasReferencePrefix + Hex.encode(new Uint8Array(fingerprint));

      const existing = Effect.gen(function* () {
        const calendar = yield* householdCalendars
          .get(id)
          .pipe(Effect.catchTag("NotFound", () => Effect.succeed(undefined)));

        if (calendar === undefined) return undefined;

        if ((yield* find(id))?.url === reference) return calendar;

        return yield* new StaleWrite({ id });
      });

      return yield* withPermit(id)(
        Effect.gen(function* () {
          const current = yield* existing;

          if (current !== undefined) return current;

          if (ownerId !== null) yield* memberStore.get(ownerId);

          return yield* write(
            {
              value: { id, name: alias.label, colour: "#808080", timeZone },
              source: "ics",
              ownerId,
            },
            undefined,
            { reference, feed: alias },
          ).pipe(
            Effect.catchTag("StaleWrite", (conflict) =>
              Effect.flatMap(existing, (current) =>
                current === undefined ? conflict : Effect.succeed(current),
              ),
            ),
          );
        }),
      );
    },
    Effect.catchTags({ SqlError: storageError, SchemaError: storageError }),
    Effect.catchDefect(storageError),
    Effect.withTracerEnabled(false),
  );

  const resolveAlias = Effect.fn(function* (id: string, row: Subscription) {
    if (!row.url.startsWith(icsAliasReferencePrefix)) return undefined;

    const aliasId = icsAliasIdForCalendar(id);
    const alias = aliasId === undefined ? undefined : aliases.get(aliasId);

    if (alias !== undefined) return alias;

    return yield* new IcsFeedError({ kind: "destination", message: icsAliasUnavailable });
  });

  const sync = Effect.fn(function* (
    id: string,
    row: Subscription,
    alias: PrivateIcsFeedAlias | undefined,
    manual: boolean,
  ) {
    const previous = manual ? undefined : (yield* store.getSyncState(id))?.value;

    const request =
      alias === undefined
        ? syncIcsFeed(id, row.url, options)
        : syncIcsFeed(id, Redacted.value(alias.url), privateOptions(alias)).pipe(
            Effect.catchTag("SqlError", storageError),
            Effect.catchDefect(storageError),
            Effect.withTracerEnabled(false),
          );

    const result = yield* request.pipe(
      Effect.provideService(HttpClient.HttpClient, http),
      Effect.result,
    );

    if (Result.isFailure(result) && Predicate.isTagged(result.failure, "NotFound"))
      return yield* result.failure;

    const state = Result.isFailure(result)
      ? (yield* store.getSyncState(id))?.value
      : result.success.state;

    const failures = Result.isFailure(result) ? Math.max(1, state?.failureCount ?? 0) : 0;

    const next = row.enabled === 1 ? yield* nextAttempt(row.poll_interval_seconds, failures) : null;

    yield* sql`
      UPDATE ${subscriptions} SET next_attempt_at = ${next}
      WHERE namespace = ${namespace} AND calendar_id = ${id}
    `;

    const contentChanged = Result.isSuccess(result) && result.success.changed;

    const statusChanged =
      previous?.lastError !== state?.lastError ||
      (previous?.lastSyncAt == null && state?.lastSyncAt != null);

    if (!contentChanged && (manual || statusChanged)) yield* notify;

    yield* Effect.fromResult(result);
  });

  const refresh = Effect.fn(
    function* (id: string) {
      yield* householdCalendars.get(id);
      const row = yield* find(id);

      if (row === undefined) {
        return yield* new InvalidCalendarRequest({
          message: "Calendar has no ICS feed subscription",
        });
      }

      const alias = yield* resolveAlias(id, row);

      yield* sync(id, row, alias, true).pipe(Effect.ensuring(reschedule));

      return yield* householdCalendars.get(id);
    },
    (effect, id) => withPermit(id)(effect),
  );

  const poll = Effect.fn(function* (id: string, cutoff: string) {
    const row = yield* find(id);

    if (row?.enabled === 1 && row.next_attempt_at !== null && row.next_attempt_at <= cutoff) {
      yield* resolveAlias(id, row).pipe(
        Effect.flatMap((alias) => sync(id, row, alias, false)),
        Effect.catchTags({ IcsFeedError: () => Effect.void, NotFound: () => Effect.void }),
      );
    }
  });

  const scheduled = (limit: number) =>
    sql<{ readonly calendar_id: string; readonly next_attempt_at: string }>`
      SELECT calendar_id, next_attempt_at FROM ${subscriptions}
      WHERE namespace = ${namespace} AND enabled = 1 AND next_attempt_at IS NOT NULL
        AND (url NOT LIKE ${icsAliasReferencePrefix + "%"} ${aliasSchedule})
      ORDER BY next_attempt_at, calendar_id LIMIT ${limit}
    `.pipe(
      Effect.map((rows) =>
        rows.map((row) => ({
          id: row.calendar_id,
          at: Date.parse(row.next_attempt_at),
        })),
      ),
    );

  yield* register({
    name: "ICS subscriptions",
    scheduled,
    poll: (id, cutoff) => poll(id, cutoff).pipe(Effect.provideService(CalendarStore, store)),
  });

  return { save, refresh, listAliases, subscribeAlias };
});

export class IcsSubscriptions extends Context.Service<
  IcsSubscriptions,
  Effect.Success<typeof makeSubscriptions>
>()("@fridgedoor/server/IcsSubscriptions") {
  static readonly layer = Layer.effect(IcsSubscriptions, makeSubscriptions);
}
