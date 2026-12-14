import {
  CalDavCredentials,
  CalDavError,
  applyCalDavChanges,
  discoverCalendars,
  fetchCalDavChanges,
  iCloudCalDavUrl,
  normalizeCalDavUrl,
  prepareCalDavSync,
} from "@fridgedoor/calendar/caldav";
import { CalendarStore, NotFound, StaleWrite } from "@fridgedoor/calendar/sql";
import { CalDavRequestFailed } from "@fridgedoor/domain/caldav";
import type { CalDavAccount, ConnectCalDavAccount } from "@fridgedoor/domain/caldav";
import { InvalidCalendarRequest, PollIntervalSeconds } from "@fridgedoor/domain/calendar";
import type { CalendarWrite } from "@fridgedoor/domain/calendar";
import { Clock, Config, Context, Effect, Layer, Predicate, Redacted, Result } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpClient } from "effect/http";
import { SqlClient, SqlError } from "effect/sql";
import { CalendarNamespace } from "../database.ts";
import { HouseholdCalendarStore } from "../calendars/store.ts";
import { IcsFeedPolicy } from "./feed-policy.ts";
import { IcsByteLimit, RequestTimeout } from "./ics-subscriptions.ts";
import { caldavAccountsTable, caldavCalendarsTable } from "../migrations/index.ts";
import { SyncScheduler } from "./sync-scheduler.ts";

const defaultPollInterval = Config.schema(
  PollIntervalSeconds,
  "CALENDAR_CALDAV_POLL_INTERVAL_SECONDS",
).pipe(Config.withDefault(300));

interface AccountRow {
  readonly id: string;
  readonly kind: CalDavAccount["kind"];
  readonly base_url: string;
  readonly username: string;
  readonly created_at: string;
  readonly updated_at: string;
}

interface Credentials {
  readonly kind: CalDavAccount["kind"];
  readonly base_url: string;
  readonly username: string;
  readonly password: Redacted.Redacted<string>;
}

interface LinkRow {
  readonly account_id: string;
  readonly href: string;
  readonly supported_sync: number;
  readonly poll_interval_seconds: number;
  readonly enabled: number;
  readonly next_attempt_at: string | null;
}

const publicAccount = (row: AccountRow): CalDavAccount => ({
  id: row.id,
  kind: row.kind,
  baseUrl: row.base_url,
  username: row.username,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const requestFailed = ({ message }: { readonly message: string }) =>
  new CalDavRequestFailed({ message });

const unknownAccount = () => new InvalidCalendarRequest({ message: "Unknown CalDAV account" });

const makeCalDavCalendars = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const http = yield* HttpClient.HttpClient;
  const namespace = yield* CalendarNamespace;
  const store = yield* CalendarStore;
  const householdCalendars = yield* HouseholdCalendarStore;
  const { withPermit, nextAttempt, register, reschedule } = yield* SyncScheduler;
  const { checkDestination } = yield* IcsFeedPolicy;
  const maxBytes = yield* IcsByteLimit;
  const timeoutMs = yield* RequestTimeout;
  const intervalDefault = yield* defaultPollInterval;
  const accounts = sql(caldavAccountsTable);
  const links = sql(caldavCalendarsTable);

  const optionsFor = (account: Credentials) => {
    const options = {
      maxBytes,
      timeoutMs,
      baseUrl: account.base_url,
      allowDestination: (url: string) =>
        checkDestination(url).pipe(
          Effect.as(true),
          Effect.catch(() => Effect.succeed(false)),
        ),
    };

    return account.kind === "icloud" ? { ...options, preset: "icloud" as const } : options;
  };

  const withAccount =
    (account: Credentials) =>
    <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      effect.pipe(
        Effect.provide(CalDavCredentials.layerBasic(account.username, account.password)),
        Effect.provideService(HttpClient.HttpClient, http),
      );

  const discover = (account: Credentials) =>
    discoverCalendars(account.base_url, optionsFor(account)).pipe(withAccount(account));

  const accountRow = Effect.fn(function* (accountId: string) {
    const [row] = yield* sql<Omit<Credentials, "password"> & { readonly password: string }>`
      SELECT kind, base_url, username, password FROM ${accounts}
      WHERE namespace = ${namespace} AND id = ${accountId}
    `.pipe(Effect.withTracerEnabled(false));

    if (row === undefined) return yield* new NotFound({ id: accountId });

    return { ...row, password: Redacted.make(row.password) };
  });

  const connect = Effect.fn(function* ({
    kind,
    username,
    password,
    ...payload
  }: ConnectCalDavAccount) {
    if (username.trim() === "" || username.includes(":") || Redacted.value(password) === "") {
      return yield* new CalDavRequestFailed({
        message:
          "A CalDAV username and password are required, and the username cannot contain a colon",
      });
    }

    const base = kind === "icloud" ? iCloudCalDavUrl : "baseUrl" in payload ? payload.baseUrl : "";
    const baseUrl = yield* normalizeCalDavUrl(base).pipe(Effect.mapError(requestFailed));

    yield* discover({ kind, username, password, base_url: baseUrl }).pipe(
      Effect.mapError(requestFailed),
    );

    const now = new Date(yield* Clock.currentTimeMillis).toISOString();

    const [row] = yield* sql<AccountRow>`
      INSERT INTO ${accounts} (namespace, id, kind, base_url, username, password, created_at, updated_at)
      VALUES (${namespace}, ${SecureRandom.uuidV4Unsafe()}, ${kind}, ${baseUrl}, ${username}, ${Redacted.value(password)}, ${now}, ${now})
      ON CONFLICT (namespace, base_url, username) DO UPDATE SET
        kind = excluded.kind, password = excluded.password, updated_at = excluded.updated_at
      RETURNING id, kind, base_url, username, created_at, updated_at
    `.pipe(
      Effect.withTracerEnabled(false),
      Effect.catchTag("SqlError", () => Effect.die("Could not store CalDAV account")),
    );

    if (row === undefined) return yield* Effect.die("CalDAV account upsert returned no row");

    return publicAccount(row);
  });

  const listAccounts = () =>
    sql<AccountRow>`
    SELECT id, kind, base_url, username, created_at, updated_at FROM ${accounts}
    WHERE namespace = ${namespace} ORDER BY created_at, id
  `.pipe(
      Effect.map((rows) => rows.map(publicAccount)),
      Effect.orDie,
    );

  const disconnect = Effect.fn(
    function* (accountId: string) {
      yield* sql.withTransaction(
        Effect.gen(function* () {
          const rows = yield* sql`
      DELETE FROM ${accounts} WHERE namespace = ${namespace} AND id = ${accountId} RETURNING id
    `;

          if (rows.length === 0) return yield* new NotFound({ id: accountId });

          yield* sql.afterCommit(reschedule);
        }),
      );
    },
    Effect.catchTag("SqlError", Effect.die),
  );

  const listCalendars = Effect.fn(
    function* (accountId: string) {
      const account = yield* accountRow(accountId);

      return yield* discover(account).pipe(Effect.mapError(requestFailed));
    },
    Effect.catchTag("SqlError", Effect.die),
  );

  const find = Effect.fn(function* (calendarId: string, forUpdate = false) {
    const lock = forUpdate
      ? sql.onDialectOrElse({ pg: () => sql`FOR UPDATE`, orElse: () => sql`` })
      : sql``;

    const [row] = yield* sql<LinkRow>`
      SELECT account_id, href, supported_sync, poll_interval_seconds, enabled, next_attempt_at
      FROM ${links} WHERE namespace = ${namespace} AND calendar_id = ${calendarId} ${lock}
    `;

    return row;
  });

  const reportSkipped = (count: number) =>
    count === 0
      ? Effect.void
      : Effect.logWarning(
          `Skipped ${count} CalDAV resources or overrides that could not be mapped`,
        );

  const save = Effect.fn(
    function* (payload: CalendarWrite, expected?: string) {
      const {
        value: { extra: _submittedExtra, ...value },
        ownerId,
      } = payload;

      const id = value.id;
      const current = expected === undefined ? undefined : yield* householdCalendars.get(id);

      if (current !== undefined && current.source !== "caldav") {
        return yield* new InvalidCalendarRequest({
          message: "Calendar source cannot be changed to CalDAV",
        });
      }

      if (current !== undefined && current.version !== expected)
        return yield* new StaleWrite({ id });

      const previous = expected === undefined ? undefined : yield* find(id);

      const link =
        payload.caldav ??
        (previous === undefined
          ? undefined
          : { accountId: previous.account_id, href: previous.href });

      if (link === undefined) {
        return yield* new InvalidCalendarRequest({
          message: "A CalDAV calendar requires an account ID and a calendar href",
        });
      }

      if (
        previous !== undefined &&
        (previous.account_id !== link.accountId || previous.href !== link.href)
      ) {
        return yield* new InvalidCalendarRequest({
          message: "Create a new calendar to read a different CalDAV collection",
        });
      }

      const initial =
        previous === undefined
          ? yield* Effect.gen(function* () {
              const account = yield* accountRow(link.accountId).pipe(
                Effect.catchTag("NotFound", unknownAccount),
              );

              const discovered = (yield* discover(account)).find(({ href }) => href === link.href);

              if (discovered === undefined) {
                return yield* new CalDavError({
                  kind: "response",
                  message: "Calendar href was absent from CalDAV discovery",
                });
              }

              const supported = discovered.supportsSyncCollection;

              const fetched = yield* fetchCalDavChanges(link.href, {
                ...optionsFor(account),
                supportsSyncCollection: supported,
              }).pipe(withAccount(account));

              return { fetched, supported };
            })
          : undefined;

      const enabled = payload.enabled ?? (previous === undefined || previous.enabled === 1);

      const interval =
        payload.pollIntervalSeconds ?? previous?.poll_interval_seconds ?? intervalDefault;

      const extra = current?.value.extra;
      const metadata = extra === undefined ? value : { ...value, extra };

      const result = yield* sql.withTransaction(
        Effect.gen(function* () {
          const calendar =
            expected === undefined
              ? yield* store.createCalendar(metadata)
              : yield* store.updateCalendar(metadata, expected);

          yield* householdCalendars.setOwner(id, ownerId, "caldav");

          const state = yield* store.getSyncState(id);

          const synced =
            initial === undefined
              ? undefined
              : yield* applyCalDavChanges(id, calendar.version, state?.version ?? null, {
                  ...initial.fetched,
                  changes: { ...initial.fetched.changes, replace: true },
                });

          const settingsChanged =
            initial !== undefined ||
            previous?.poll_interval_seconds !== interval ||
            previous?.enabled !== Number(enabled);

          const next = !enabled
            ? null
            : settingsChanged
              ? yield* nextAttempt(
                  interval,
                  synced?.state.failureCount ?? state?.value.failureCount ?? 0,
                )
              : previous.next_attempt_at;

          const supported =
            initial === undefined ? (previous?.supported_sync ?? 0) : Number(initial.supported);

          yield* sql`
        INSERT INTO ${links} (namespace, calendar_id, account_id, href, supported_sync, poll_interval_seconds, enabled, next_attempt_at)
        VALUES (${namespace}, ${id}, ${link.accountId}, ${link.href}, ${supported}, ${interval}, ${Number(enabled)}, ${next})
        ON CONFLICT (namespace, calendar_id) DO UPDATE SET
          poll_interval_seconds = excluded.poll_interval_seconds,
          enabled = excluded.enabled, next_attempt_at = excluded.next_attempt_at
      `.pipe(
            Effect.catchIf(
              (error) => error.reason instanceof SqlError.ConstraintError,
              unknownAccount,
            ),
          );

          yield* sql.afterCommit(reschedule);

          return {
            calendar: yield* householdCalendars.get(id),
            skipped: synced?.skipped.length ?? 0,
          };
        }),
      );

      yield* reportSkipped(result.skipped);

      return result.calendar;
    },
    (effect, payload, _expected?: string) => withPermit(payload.value.id)(effect),
  );

  const sync = Effect.fn(function* (calendarId: string, row: LinkRow) {
    const account = yield* accountRow(row.account_id);

    const commit = yield* prepareCalDavSync(calendarId, row.href, {
      ...optionsFor(account),
      supportsSyncCollection: row.supported_sync === 1,
    }).pipe(withAccount(account));

    const result = yield* sql.withTransaction(
      Effect.gen(function* () {
        const current = yield* find(calendarId, true);

        if (current?.account_id !== row.account_id || current.href !== row.href) return undefined;

        const result = yield* commit.pipe(Effect.result);
        const failure = Result.isFailure(result) ? result.failure : undefined;

        if (failure !== undefined && !Predicate.isTagged(failure, "CalDavError"))
          return yield* failure;

        const failures =
          failure === undefined
            ? 0
            : ((yield* store.getSyncState(calendarId))?.value.failureCount ?? 1);

        const next =
          current.enabled === 1
            ? yield* nextAttempt(
                current.poll_interval_seconds,
                failures,
                failure?.retryAfterSeconds,
              )
            : null;

        yield* sql`
          UPDATE ${links} SET next_attempt_at = ${next}
          WHERE namespace = ${namespace} AND calendar_id = ${calendarId}
        `;

        return result;
      }),
    );

    if (result === undefined) return;

    if (Result.isSuccess(result)) yield* reportSkipped(result.success.skipped.length);

    return yield* Effect.fromResult(result);
  });

  const refresh = Effect.fn(
    function* (calendarId: string) {
      yield* householdCalendars.get(calendarId);

      const row = yield* find(calendarId);

      if (row === undefined) {
        return yield* new InvalidCalendarRequest({
          message: "Calendar is not linked to a CalDAV account",
        });
      }

      yield* sync(calendarId, row);

      return yield* householdCalendars.get(calendarId);
    },
    (effect, id) => withPermit(id)(effect).pipe(Effect.ensuring(reschedule)),
  );

  const scheduled = (limit: number) =>
    sql<{ readonly calendar_id: string; readonly next_attempt_at: string }>`
      SELECT calendar_id, next_attempt_at FROM ${links}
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

  const poll = Effect.fn(function* (calendarId: string, cutoff: string) {
    const row = yield* find(calendarId);

    if (row?.enabled === 1 && row.next_attempt_at !== null && row.next_attempt_at <= cutoff) {
      yield* sync(calendarId, row).pipe(
        Effect.catchTags({ CalDavError: () => Effect.void, NotFound: () => Effect.void }),
      );
    }
  });

  yield* register({
    name: "CalDAV calendars",
    scheduled,
    poll: (calendarId, cutoff) =>
      poll(calendarId, cutoff).pipe(Effect.provideService(CalendarStore, store)),
  });

  return { connect, disconnect, listAccounts, listCalendars, save, refresh };
});

export class CalDavCalendars extends Context.Service<
  CalDavCalendars,
  Effect.Success<typeof makeCalDavCalendars>
>()("@fridgedoor/server/CalDavCalendars") {
  static readonly layer = Layer.effect(CalDavCalendars, makeCalDavCalendars);
}
