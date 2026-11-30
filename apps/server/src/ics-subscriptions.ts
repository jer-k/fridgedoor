import { CalendarStore, StaleWrite } from "@fridgedoor/calendar/sql";
import {
  applyIcsFeed,
  fetchIcsFeed,
  normalizeIcsFeedUrl,
  syncIcsFeed,
} from "@fridgedoor/calendar/sync";
import type { CalendarWrite } from "@fridgedoor/domain/calendar";
import { InvalidCalendarRequest, PollIntervalSeconds } from "@fridgedoor/domain/calendar";
import {
  Clock,
  Config,
  Context,
  Effect,
  Layer,
  Predicate,
  Random,
  Schedule,
  Result,
  Schema,
  Semaphore,
} from "effect";
import { HttpClient } from "effect/http";
import { SqlClient } from "effect/sql";
import { CalendarNamespace } from "./database.ts";
import { Household } from "./household.ts";
import { IcsFeedPolicy } from "./ics-feed-network.ts";
import { subscriptionsTable } from "./migrations/index.ts";

export const IcsByteLimit = Config.schema(
  Schema.Int.check(Schema.isGreaterThan(0)),
  "CALENDAR_ICS_MAX_BYTES",
).pipe(Config.withDefault(10 * 1024 * 1024));

const defaultPollInterval = Config.schema(
  PollIntervalSeconds,
  "CALENDAR_ICS_POLL_INTERVAL_SECONDS",
).pipe(Config.withDefault(900));

const requestTimeout = Config.schema(
  Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 120_000 })),
  "CALENDAR_ICS_TIMEOUT_MS",
).pipe(Config.withDefault(20_000));

const maxBackoffSeconds = 86_400;

const maxConcurrentPolls = 16;

interface Subscription {
  readonly url: string;
  readonly poll_interval_seconds: number;
  readonly enabled: number;
  readonly next_attempt_at: string | null;
}

const nextAttempt = Effect.fn(function* (intervalSeconds: number, failures: number) {
  const now = yield* Clock.currentTimeMillis;
  const jitter = yield* Random.nextBetween(0.9, 1.1);

  const delaySeconds = Math.min(
    intervalSeconds * 2 ** Math.min(failures, 17) * jitter,
    maxBackoffSeconds,
  );

  return new Date(now + Math.round(delaySeconds * 1000)).toISOString();
});

const makeSubscriptions = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const http = yield* HttpClient.HttpClient;
  const namespace = yield* CalendarNamespace;
  const store = yield* CalendarStore;
  const household = yield* Household;
  const maxBytes = yield* IcsByteLimit;
  const timeoutMs = yield* requestTimeout;
  const intervalDefault = yield* defaultPollInterval;
  const { checkDestination } = yield* IcsFeedPolicy;
  const subscriptions = sql(subscriptionsTable);
  const locks = new Map<string, { readonly gate: Semaphore.Semaphore; references: number }>();
  const polling = new Set<string>();
  const options = { maxBytes, timeoutMs, checkDestination };

  const withPermit =
    (id: string) =>
    <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      Effect.acquireUseRelease(
        Effect.sync(() => {
          const lock = locks.get(id) ?? { gate: Semaphore.makeUnsafe(1), references: 0 };
          lock.references++;
          locks.set(id, lock);

          return lock;
        }),
        ({ gate }) => gate.withPermit(effect),
        (lock) =>
          Effect.sync(() => {
            lock.references--;

            if (lock.references === 0) locks.delete(id);
          }),
      );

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

          return yield* household.getCalendar(id);
        }),
      );
    },
    (effect, payload, _expected?: string) => withPermit(payload.value.id)(effect),
  );

  const sync = Effect.fn(function* (id: string, row: Subscription) {
    const result = yield* syncIcsFeed(id, row.url, options).pipe(
      Effect.provideService(HttpClient.HttpClient, http),
      Effect.result,
    );

    if (Result.isFailure(result) && Predicate.isTagged(result.failure, "NotFound"))
      return yield* result.failure;

    const failures = Result.isFailure(result)
      ? Math.max(1, (yield* store.getSyncState(id))?.value.failureCount ?? 0)
      : 0;

    const next = row.enabled === 1 ? yield* nextAttempt(row.poll_interval_seconds, failures) : null;

    yield* sql`
      UPDATE ${subscriptions} SET next_attempt_at = ${next}
      WHERE namespace = ${namespace} AND calendar_id = ${id}
    `;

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

      yield* sync(id, row);

      return yield* household.getCalendar(id);
    },
    (effect, id) => withPermit(id)(effect),
  );

  const poll = Effect.fn(
    function* (id: string, cutoff: string) {
      const row = yield* find(id);

      if (row?.enabled === 1 && row.next_attempt_at !== null && row.next_attempt_at <= cutoff) {
        yield* sync(id, row).pipe(
          Effect.catchTags({ IcsFeedError: () => Effect.void, NotFound: () => Effect.void }),
        );
      }
    },
    (effect, id) => withPermit(id)(effect),
  );

  const pollDue = Effect.gen(function* () {
    const now = new Date(yield* Clock.currentTimeMillis).toISOString();

    const rows = yield* sql<{ readonly calendar_id: string }>`
      SELECT calendar_id FROM ${subscriptions}
      WHERE namespace = ${namespace} AND enabled = 1 AND next_attempt_at <= ${now}
      ORDER BY next_attempt_at, calendar_id LIMIT ${maxConcurrentPolls}
    `;

    for (const { calendar_id: id } of rows) {
      if (polling.size >= maxConcurrentPolls) break;

      if (polling.has(id)) continue;

      polling.add(id);

      yield* poll(id, now).pipe(
        Effect.catch(() => Effect.logWarning("Could not update an ICS subscription")),
        Effect.ensuring(
          Effect.sync(() => {
            polling.delete(id);
          }),
        ),
        Effect.forkScoped,
      );
    }
  });

  yield* pollDue.pipe(
    Effect.catch(() => Effect.logWarning("Could not query due ICS subscriptions")),
    Effect.repeat(Schedule.spaced("1 second")),
    Effect.forkScoped,
  );

  return { save, refresh, withPermit };
});

export class IcsSubscriptions extends Context.Service<
  IcsSubscriptions,
  Effect.Success<typeof makeSubscriptions>
>()("@fridgedoor/server/IcsSubscriptions") {
  static readonly layer = Layer.effect(IcsSubscriptions, makeSubscriptions);
}
