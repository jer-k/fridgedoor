import { CalendarStore, StaleWrite } from "@fridgedoor/calendar/sql";
import {
  applyIcsFeed,
  fetchIcsFeed,
  normalizeIcsFeedUrl,
  syncIcsFeed,
} from "@fridgedoor/calendar/sync";
import type { CalendarWrite } from "@fridgedoor/domain/calendar";
import { InvalidCalendarRequest, PollIntervalSeconds } from "@fridgedoor/domain/calendar";
import { Config, Context, Effect, Layer, Predicate, Result, Schema } from "effect";
import { HttpClient } from "effect/http";
import { SqlClient } from "effect/sql";
import { CalendarNamespace } from "./database.ts";
import { Household } from "./household.ts";
import { IcsFeedPolicy } from "./feed-policy.ts";
import { subscriptionsTable } from "./migrations/index.ts";
import { SyncScheduler } from "./sync-scheduler.ts";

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
  readonly url: string;
  readonly poll_interval_seconds: number;
  readonly enabled: number;
  readonly next_attempt_at: string | null;
}

const makeSubscriptions = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const http = yield* HttpClient.HttpClient;
  const namespace = yield* CalendarNamespace;
  const store = yield* CalendarStore;
  const household = yield* Household;
  const maxBytes = yield* IcsByteLimit;
  const timeoutMs = yield* RequestTimeout;
  const { withPermit, nextAttempt, register, reschedule } = yield* SyncScheduler;
  const intervalDefault = yield* defaultPollInterval;
  const { checkDestination } = yield* IcsFeedPolicy;
  const subscriptions = sql(subscriptionsTable);
  const options = { maxBytes, timeoutMs, checkDestination };

  const find = Effect.fn(function* (id: string) {
    const [row] = yield* sql<Subscription>`
      SELECT url, poll_interval_seconds, enabled, next_attempt_at
      FROM ${subscriptions} WHERE namespace = ${namespace} AND calendar_id = ${id}
    `;

    return row;
  });

  const save = Effect.fn(
    function* (payload: CalendarWrite, expected?: string) {
      const {
        value: { extra: _submittedExtra, ...value },
        ownerId,
      } = payload;

      const id = value.id;
      const current = expected === undefined ? undefined : yield* household.getCalendar(id);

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
      const enabled = payload.enabled ?? (previous === undefined || previous.enabled === 1);

      const interval =
        payload.pollIntervalSeconds ?? previous?.poll_interval_seconds ?? intervalDefault;

      const url =
        payload.url === undefined ? previous?.url : yield* normalizeIcsFeedUrl(payload.url);

      if (url === undefined) {
        return yield* new InvalidCalendarRequest({
          message: "An ICS subscription requires a feed URL",
        });
      }

      const snapshot =
        url === previous?.url
          ? undefined
          : yield* fetchIcsFeed(url, options).pipe(
              Effect.provideService(HttpClient.HttpClient, http),
            );

      return yield* sql.withTransaction(
        Effect.gen(function* () {
          const calendar =
            expected === undefined
              ? yield* store.createCalendar(metadata)
              : yield* store.updateCalendar(metadata, expected);

          yield* household.setOwner(id, ownerId, "ics");

          const state = yield* store.getSyncState(id);

          const synced =
            snapshot === undefined
              ? state?.value
              : (yield* applyIcsFeed(id, calendar.version, state, snapshot)).state;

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

          return yield* household.getCalendar(id);
        }),
      );
    },
    (effect, payload, _expected?: string) => withPermit(payload.value.id)(effect),
  );

  const sync = Effect.fn(function* (id: string, row: Subscription, manual: boolean) {
    const previous = manual ? undefined : (yield* store.getSyncState(id))?.value;

    const result = yield* syncIcsFeed(id, row.url, options).pipe(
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

    if (!contentChanged && (manual || statusChanged)) yield* store.notifyChange;

    yield* Effect.fromResult(result);
  });

  const refresh = Effect.fn(
    function* (id: string) {
      yield* household.getCalendar(id);
      const row = yield* find(id);

      if (row === undefined) {
        return yield* new InvalidCalendarRequest({
          message: "Calendar has no ICS feed subscription",
        });
      }

      yield* sync(id, row, true);

      return yield* household.getCalendar(id);
    },
    (effect, id) => withPermit(id)(effect).pipe(Effect.ensuring(reschedule)),
  );

  const poll = Effect.fn(function* (id: string, cutoff: string) {
    const row = yield* find(id);

    if (row?.enabled === 1 && row.next_attempt_at !== null && row.next_attempt_at <= cutoff) {
      yield* sync(id, row, false).pipe(
        Effect.catchTags({ IcsFeedError: () => Effect.void, NotFound: () => Effect.void }),
      );
    }
  });

  const scheduled = (limit: number) =>
    sql<{ readonly calendar_id: string; readonly next_attempt_at: string }>`
      SELECT calendar_id, next_attempt_at FROM ${subscriptions}
      WHERE namespace = ${namespace} AND enabled = 1 AND next_attempt_at IS NOT NULL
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

  return { save, refresh };
});

export class IcsSubscriptions extends Context.Service<
  IcsSubscriptions,
  Effect.Success<typeof makeSubscriptions>
>()("@fridgedoor/server/IcsSubscriptions") {
  static readonly layer = Layer.effect(IcsSubscriptions, makeSubscriptions);
}
