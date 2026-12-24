import { editOccurrence } from "@fridgedoor/calendar";
import { recurrenceKey } from "@fridgedoor/calendar/model";
import {
  GoogleAccessToken,
  GoogleCalendarError,
  applyGoogleChanges,
  authorizationUrl,
  exchangeCode,
  fetchGoogleChanges,
  googleCalendarScopes,
  listCalendars,
  makePkce,
  makeRefreshTokenProvider,
  randomUrlToken,
  refreshAccessToken,
  mutateGoogleEvent,
  googleInstance,
  googleTime,
  type GoogleMutation,
  prepareGoogleSync,
} from "@fridgedoor/calendar/google";
import { CalendarStore, NotFound, StaleWrite } from "@fridgedoor/calendar/sql";
import {
  type CalendarWrite,
  GoogleNotConfigured,
  GoogleWriteUnconfirmed,
  ReadOnlyCalendar,
  type GoogleWriteAccess,
  type GoogleCreate,
  type GoogleUpdate,
  type GoogleTarget,
  InvalidCalendarRequest,
  PollIntervalSeconds,
} from "@fridgedoor/domain/calendar";
import { GoogleRequestFailed } from "@fridgedoor/domain/google";
import type { GoogleAccount } from "@fridgedoor/domain/google";
import { Clock, Config, Context, Effect, Layer, Option, Predicate, Redacted, Result } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpClient } from "effect/http";
import { SqlClient } from "effect/sql";
import { HouseholdChanges } from "../changes/household-changes.ts";
import { CalendarNamespace } from "../database.ts";
import { HouseholdCalendarStore } from "../calendars/store.ts";
import { googleFields } from "./google-appointment.ts";
import { IcsFeedPolicy } from "./feed-policy.ts";
import { IcsByteLimit, RequestTimeout } from "./ics-subscriptions.ts";
import { googleAccountsTable, googleCalendarsTable } from "../migrations/index.ts";
import { SyncScheduler } from "./sync-scheduler.ts";

const clientId = Config.String("GOOGLE_CLIENT_ID").pipe(Config.option);

const clientSecret = Config.Redacted("GOOGLE_CLIENT_SECRET").pipe(Config.option);

const redirectUri = Config.String("GOOGLE_REDIRECT_URI").pipe(Config.option);

const defaultPollInterval = Config.schema(
  PollIntervalSeconds,
  "CALENDAR_GOOGLE_POLL_INTERVAL_SECONDS",
).pipe(Config.withDefault(300));

const pendingTtlMillis = 10 * 60 * 1000;

const maxPendingAuthorizations = 64;

interface AccountRow {
  readonly id: string;
  readonly email: string | null;
  readonly refresh_token: string;
  readonly created_at: string;
  readonly updated_at: string;
}

interface LinkRow {
  readonly account_id: string;
  readonly google_calendar_id: string;
  readonly poll_interval_seconds: number;
  readonly enabled: number;
  readonly next_attempt_at: string | null;
}

const publicAccount = (row: AccountRow): GoogleAccount => ({
  id: row.id,
  email: row.email,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const requestFailed = ({ message }: { readonly message: string }) =>
  new GoogleRequestFailed({ message });

const makeGoogleCalendars = Effect.gen(function* () {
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
  const id = Option.getOrUndefined(yield* clientId)?.trim();
  const secret = Option.getOrUndefined(yield* clientSecret);
  const redirect = Option.getOrUndefined(yield* redirectUri)?.trim();
  const accounts = sql(googleAccountsTable);
  const links = sql(googleCalendarsTable);

  const client =
    id === undefined || id === "" || secret === undefined || Redacted.value(secret) === ""
      ? undefined
      : { clientId: id, clientSecret: secret };

  const options = {
    maxBytes,
    timeoutMs,
    allowDestination: (url: string) =>
      checkDestination(url).pipe(
        Effect.as(true),
        Effect.catch(() => Effect.succeed(false)),
      ),
  };

  const credentials = new Map<
    string,
    { readonly refreshToken: string; readonly service: GoogleAccessToken["Service"] }
  >();

  const pending = new Map<
    string,
    { readonly verifier: Redacted.Redacted<string>; readonly expiresAt: number }
  >();

  const requireClient = Effect.suspend(() =>
    client === undefined
      ? Effect.fail(
          new GoogleNotConfigured({
            message: "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to use Google Calendar",
          }),
        )
      : Effect.succeed(client),
  );

  const status = () => ({
    enabled: client !== undefined,
    webFlow: client !== undefined && !!redirect,
  });

  const accountRow = Effect.fn(function* (accountId: string) {
    const [row] = yield* sql<AccountRow>`
      SELECT id, email, refresh_token, created_at, updated_at FROM ${accounts}
      WHERE namespace = ${namespace} AND id = ${accountId}
    `;

    if (row === undefined) return yield* new NotFound({ id: accountId });

    return row;
  });

  const credentialsFor = Effect.fn(function* (row: AccountRow) {
    const configured = yield* requireClient;
    const cached = credentials.get(row.id);

    if (cached !== undefined && cached.refreshToken === row.refresh_token) return cached.service;

    const service = yield* makeRefreshTokenProvider({
      ...configured,
      ...options,
      refreshToken: Redacted.make(row.refresh_token),
    }).pipe(Effect.provideService(HttpClient.HttpClient, http));

    credentials.set(row.id, { refreshToken: row.refresh_token, service });

    return service;
  });

  const withAccount =
    (row: AccountRow) =>
    <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      Effect.flatMap(credentialsFor(row), (service) =>
        effect.pipe(
          Effect.provideService(GoogleAccessToken, service),
          Effect.provideService(HttpClient.HttpClient, http),
        ),
      );

  const listAccounts = () =>
    sql<AccountRow>`
      SELECT id, email, refresh_token, created_at, updated_at FROM ${accounts}
      WHERE namespace = ${namespace} ORDER BY created_at, id
    `.pipe(Effect.map((rows) => rows.map(publicAccount)));

  const connect = Effect.fn(function* (refreshToken: Redacted.Redacted<string>) {
    const configured = yield* requireClient;
    const token = Redacted.value(refreshToken);

    const service = yield* makeRefreshTokenProvider({
      ...configured,
      ...options,
      refreshToken,
    }).pipe(Effect.provideService(HttpClient.HttpClient, http));

    const calendars = yield* listCalendars(options).pipe(
      Effect.provideService(GoogleAccessToken, service),
      Effect.provideService(HttpClient.HttpClient, http),
      Effect.mapError(requestFailed),
    );

    const email = calendars.find(({ primary }) => primary)?.id ?? null;
    const now = new Date(yield* Clock.currentTimeMillis).toISOString();

    const row = yield* sql.withTransaction(
      Effect.gen(function* () {
        const [saved] = yield* sql<AccountRow>`
      INSERT INTO ${accounts} (namespace, id, email, refresh_token, created_at, updated_at)
      VALUES (${namespace}, ${SecureRandom.uuidV4Unsafe()}, ${email}, ${token}, ${now}, ${now})
      ON CONFLICT (namespace, email) DO UPDATE SET
        refresh_token = excluded.refresh_token, updated_at = excluded.updated_at
      RETURNING id, email, refresh_token, created_at, updated_at
    `;

        if (saved === undefined) return yield* Effect.die("Google account upsert returned no row");

        const linked = yield* sql<{ readonly calendar_id: string }>`SELECT calendar_id FROM ${links}
      WHERE namespace = ${namespace} AND account_id = ${saved.id}`;

        for (const { calendar_id } of linked) {
          yield* sql`UPDATE ${links} SET link_id = ${SecureRandom.uuidV4Unsafe()}, write_account_revision = NULL
        WHERE namespace = ${namespace} AND account_id = ${saved.id} AND calendar_id = ${calendar_id}`;
        }

        if (linked.length) yield* (yield* HouseholdChanges).notify;

        return saved;
      }),
    );

    credentials.set(row.id, { refreshToken: token, service });

    return publicAccount(row);
  });

  const disconnect = Effect.fn(function* (accountId: string) {
    yield* sql.withTransaction(
      Effect.gen(function* () {
        const rows = yield* sql`
      DELETE FROM ${accounts} WHERE namespace = ${namespace} AND id = ${accountId} RETURNING id
    `;

        if (rows.length === 0) return yield* new NotFound({ id: accountId });

        yield* sql.afterCommit(
          Effect.sync(() => {
            credentials.delete(accountId);
          }).pipe(Effect.andThen(reschedule)),
        );
      }),
    );
  });

  const calendarsOf = Effect.fn(function* (accountId: string) {
    const row = yield* accountRow(accountId);

    return yield* listCalendars(options).pipe(withAccount(row), Effect.mapError(requestFailed));
  });

  const prune = (now: number) => {
    for (const [state, entry] of pending) {
      if (entry.expiresAt <= now) pending.delete(state);
    }

    for (const state of pending.keys()) {
      if (pending.size < maxPendingAuthorizations) break;
      pending.delete(state);
    }
  };

  const startAuthorization = Effect.fn(function* (loginHint?: string) {
    const configured = yield* requireClient;

    if (!redirect) {
      return yield* new GoogleNotConfigured({
        message: "Set GOOGLE_REDIRECT_URI to use the web sign-in flow",
      });
    }

    const now = yield* Clock.currentTimeMillis;
    const state = yield* randomUrlToken();
    const pkce = yield* makePkce;
    prune(now);
    pending.set(state, { verifier: pkce.verifier, expiresAt: now + pendingTtlMillis });

    const request = {
      clientId: configured.clientId,
      redirectUri: redirect,
      scopes: googleCalendarScopes,
      state,
      codeChallenge: pkce.challenge,
    };

    return {
      authorizationUrl: authorizationUrl(
        loginHint === undefined ? request : { ...request, loginHint },
      ),
    };
  });

  const completeAuthorization = Effect.fn(function* (query: {
    readonly code?: string;
    readonly state?: string;
    readonly error?: string;
  }) {
    const configured = yield* requireClient;

    if (!redirect) {
      return yield* new GoogleNotConfigured({
        message: "Set GOOGLE_REDIRECT_URI to use the web sign-in flow",
      });
    }

    const now = yield* Clock.currentTimeMillis;
    const entry = query.state === undefined ? undefined : pending.get(query.state);

    if (query.state !== undefined) pending.delete(query.state);

    if (entry === undefined || entry.expiresAt <= now) {
      return yield* new InvalidCalendarRequest({
        message: "The Google sign-in expired or was already used. Start again.",
      });
    }

    if (query.error !== undefined || query.code === undefined) {
      return yield* new InvalidCalendarRequest({ message: "Google sign-in was cancelled" });
    }

    const tokens = yield* exchangeCode({
      ...configured,
      ...options,
      code: Redacted.make(query.code),
      codeVerifier: entry.verifier,
      redirectUri: redirect,
    }).pipe(Effect.provideService(HttpClient.HttpClient, http), Effect.mapError(requestFailed));

    const account = yield* connect(tokens.refreshToken);

    return `Connected Google account ${account.email ?? account.id}. You can close this tab.`;
  });

  const find = Effect.fn(function* (calendarId: string, forUpdate = false) {
    const lock = forUpdate
      ? sql.onDialectOrElse({ pg: () => sql`FOR UPDATE`, orElse: () => sql`` })
      : sql``;

    const [row] = yield* sql<LinkRow>`
      SELECT account_id, google_calendar_id, poll_interval_seconds, enabled, next_attempt_at
      FROM ${links} WHERE namespace = ${namespace} AND calendar_id = ${calendarId} ${lock}
    `;

    return row;
  });

  const save = Effect.fn(
    function* (payload: CalendarWrite, expected?: string) {
      const {
        value: { extra: _submittedExtra, ...value },
        ownerId,
      } = payload;

      const calendarId = value.id;

      const current =
        expected === undefined ? undefined : yield* householdCalendars.get(calendarId);

      if (current !== undefined && current.source !== "google") {
        return yield* new InvalidCalendarRequest({
          message: "Calendar source cannot be changed to Google",
        });
      }

      if (current !== undefined && current.version !== expected) {
        return yield* new StaleWrite({ id: calendarId });
      }

      const previous = expected === undefined ? undefined : yield* find(calendarId);

      const link =
        payload.google ??
        (previous === undefined
          ? undefined
          : { accountId: previous.account_id, calendarId: previous.google_calendar_id });

      if (link === undefined && current === undefined) {
        return yield* new InvalidCalendarRequest({
          message: "A Google calendar requires an account ID and a Google calendar ID",
        });
      }

      if (
        previous !== undefined &&
        (previous.account_id !== link?.accountId || previous.google_calendar_id !== link.calendarId)
      ) {
        return yield* new InvalidCalendarRequest({
          message: "Create a new calendar to read a different Google calendar",
        });
      }

      const enabled = payload.enabled ?? (previous === undefined || previous.enabled === 1);

      const interval =
        payload.pollIntervalSeconds ?? previous?.poll_interval_seconds ?? intervalDefault;

      const changes =
        link === undefined || previous !== undefined
          ? undefined
          : yield* requireClient.pipe(
              Effect.andThen(accountRow(link.accountId)),
              Effect.catchTag("NotFound", () =>
                Effect.fail(new InvalidCalendarRequest({ message: "Unknown Google account" })),
              ),
              Effect.flatMap((account) =>
                fetchGoogleChanges(link.calendarId, null, options).pipe(withAccount(account)),
              ),
            );

      const extra = current?.value.extra;
      const metadata = extra === undefined ? value : { ...value, extra };

      return yield* sql.withTransaction(
        Effect.gen(function* () {
          const calendar =
            expected === undefined
              ? yield* store.createCalendar(metadata)
              : yield* store.updateCalendar(metadata, expected);

          yield* householdCalendars.setOwner(calendarId, ownerId, "google");

          const state = yield* store.getSyncState(calendarId);

          const synced =
            changes === undefined
              ? state?.value
              : (yield* applyGoogleChanges(
                  calendarId,
                  calendar.version,
                  state?.version ?? null,
                  changes,
                )).state;

          yield* sql.afterCommit(reschedule);

          if (link === undefined) return yield* householdCalendars.get(calendarId);

          const settingsChanged =
            changes !== undefined ||
            interval !== previous?.poll_interval_seconds ||
            previous.enabled !== Number(enabled);

          const next = !enabled
            ? null
            : settingsChanged
              ? yield* nextAttempt(interval, synced?.failureCount ?? 0)
              : previous.next_attempt_at;

          yield* sql`
            INSERT INTO ${links} (namespace, calendar_id, account_id, google_calendar_id, poll_interval_seconds, enabled, next_attempt_at, link_id)
            VALUES (${namespace}, ${calendarId}, ${link.accountId}, ${link.calendarId}, ${interval}, ${Number(enabled)}, ${next}, ${SecureRandom.uuidV4Unsafe()})
            ON CONFLICT (namespace, calendar_id) DO UPDATE SET
              poll_interval_seconds = excluded.poll_interval_seconds,
              enabled = excluded.enabled, next_attempt_at = excluded.next_attempt_at
          `;

          return yield* householdCalendars.get(calendarId);
        }),
      );
    },
    (effect, payload, _expected?: string) => withPermit(payload.value.id)(effect),
  );

  const sync = Effect.fn(function* (calendarId: string, row: LinkRow) {
    const account = yield* accountRow(row.account_id);

    const prepared = yield* prepareGoogleSync(calendarId, row.google_calendar_id, options).pipe(
      withAccount(account),
      Effect.result,
    );

    const result = yield* sql.withTransaction(
      Effect.gen(function* () {
        const current = yield* find(calendarId, true);

        if (
          current?.account_id !== row.account_id ||
          current.google_calendar_id !== row.google_calendar_id
        )
          return undefined;

        const result = yield* Effect.flatten(Effect.fromResult(prepared)).pipe(Effect.result);

        if (Result.isFailure(result)) {
          const error = result.failure;

          if (Predicate.isTagged(error, "GoogleNotConfigured")) {
            const calendar = yield* store.getCalendar(calendarId);
            const previous = yield* store.getSyncState(calendarId);
            const old = previous?.value;

            yield* store.applyRemoteChanges(
              calendarId,
              calendar.version,
              previous?.version ?? null,
              {
                cursor: old?.cursor ?? null,
                etag: null,
                lastSyncAt: old?.lastSyncAt ?? null,
                lastError: error.message,
                failureCount: Math.min((old?.failureCount ?? 0) + 1, 2_147_483_647),
              },
            );
          } else if (!Predicate.isTagged(error, "GoogleCalendarError")) {
            return yield* error;
          }
        }

        const failures = Result.isFailure(result)
          ? Math.max(1, (yield* store.getSyncState(calendarId))?.value.failureCount ?? 0)
          : 0;

        const retryAfter =
          Result.isFailure(result) && result.failure instanceof GoogleCalendarError
            ? result.failure.retryAfterSeconds
            : undefined;

        const next =
          current.enabled === 1
            ? yield* nextAttempt(current.poll_interval_seconds, failures, retryAfter)
            : null;

        yield* sql`
          UPDATE ${links} SET next_attempt_at = ${next}
          WHERE namespace = ${namespace} AND calendar_id = ${calendarId}
        `;

        return result;
      }),
    );

    if (result === undefined) return;

    if (Result.isSuccess(result) && result.success.skipped.length > 0) {
      yield* Effect.logWarning(
        `Skipped ${result.success.skipped.length} Google events that could not be mapped`,
      );
    }

    return yield* Effect.fromResult(result);
  });

  const refresh = Effect.fn(
    function* (calendarId: string) {
      yield* householdCalendars.get(calendarId);
      const row = yield* find(calendarId);

      if (row === undefined) {
        return yield* new InvalidCalendarRequest({
          message: "Calendar is not linked to a Google account",
        });
      }

      yield* requireClient;

      yield* sync(calendarId, row);

      return yield* householdCalendars.get(calendarId);
    },
    (effect, calendarId) => withPermit(calendarId)(effect).pipe(Effect.ensuring(reschedule)),
  );

  const authorize = Effect.fn(function* (calendarId: string, row: LinkRow) {
    const blocked = new ReadOnlyCalendar({ id: calendarId });
    const account = yield* accountRow(row.account_id);

    const grant = yield* refreshAccessToken({
      ...(yield* requireClient),
      ...options,
      refreshToken: Redacted.make(account.refresh_token),
    }).pipe(
      Effect.provideService(HttpClient.HttpClient, http),
      Effect.mapError(
        () =>
          new GoogleCalendarError({
            kind: "auth",
            message: "Could not verify Google authorization",
          }),
      ),
    );

    if (!grant.scopes?.includes("https://www.googleapis.com/auth/calendar.events"))
      return yield* blocked;
    const authorized = GoogleAccessToken.layerStatic(grant.accessToken);

    const targets = (yield* listCalendars(options).pipe(
      Effect.provide(authorized),
      Effect.provideService(HttpClient.HttpClient, http),
    )).filter((entry) => entry.id === row.google_calendar_id);

    const [target] = targets;

    if (
      targets.length !== 1 ||
      !target ||
      target.primary ||
      !target.secondary ||
      !["writer", "owner"].includes(target.accessRole ?? "")
    )
      return yield* blocked;

    return { authorized, target };
  });

  const setWrites = Effect.fn(
    function* (calendarId: string, change: typeof GoogleWriteAccess.Type) {
      const calendar = yield* householdCalendars.get(calendarId);

      if (!calendar.googleAccountUpdatedAt) return yield* new ReadOnlyCalendar({ id: calendarId });
      const stale = new StaleWrite({ id: calendarId });
      const row = yield* find(calendarId);

      if (
        !row ||
        calendar.googleLinkId !== change.linkId ||
        calendar.googleAccountUpdatedAt !== change.accountUpdatedAt ||
        row.account_id !== calendar.google?.accountId ||
        row.google_calendar_id !== calendar.google.calendarId
      )
        return yield* stale;

      if (change.enabled) yield* authorize(calendarId, row);
      const { notify } = yield* HouseholdChanges;

      return yield* sql.withTransaction(
        Effect.gen(function* () {
          const updated = yield* sql`UPDATE ${links}
        SET write_account_revision = ${change.enabled ? change.accountUpdatedAt : null}, link_id = ${SecureRandom.uuidV4Unsafe()}
        WHERE namespace = ${namespace} AND calendar_id = ${calendarId} AND link_id = ${change.linkId}
          AND account_id = ${row.account_id} AND google_calendar_id = ${row.google_calendar_id}
          AND EXISTS (SELECT 1 FROM ${accounts} WHERE namespace = ${namespace}
            AND id = ${row.account_id} AND updated_at = ${change.accountUpdatedAt})
        RETURNING calendar_id`;

          if (!updated.length) return yield* stale;
          yield* notify;

          return yield* householdCalendars.get(calendarId);
        }),
      );
    },
    (effect, calendarId) => withPermit(calendarId)(effect),
  );

  type Removal = typeof GoogleTarget.Type & {
    readonly uid: string;
    readonly version: string;
    readonly linkId: string;
  };

  type Change =
    | typeof GoogleCreate.Type
    | (typeof GoogleUpdate.Type & { readonly uid: string })
    | Removal;

  const write = Effect.fn(
    function* (calendarId: string, change: Change) {
      const blocked = new ReadOnlyCalendar({ id: calendarId });
      const calendar = yield* householdCalendars.get(calendarId);

      if (!calendar.googleWrites) return yield* blocked;

      if (calendar.googleLinkId !== change.linkId) return yield* new StaleWrite({ id: calendarId });
      const row = yield* find(calendarId);

      if (
        row === undefined ||
        calendar.google?.accountId !== row.account_id ||
        calendar.google.calendarId !== row.google_calendar_id
      )
        return yield* blocked;

      const { authorized, target } = yield* authorize(calendarId, row);
      const stale = new StaleWrite({ id: "uid" in change ? change.uid : calendarId });
      let mutation: GoogleMutation;

      if ("requestId" in change) {
        mutation = {
          method: "POST",
          id: "fd" + change.requestId.replaceAll("-", ""),
          fields: yield* googleFields(change.event),
        };
      } else {
        const stored = yield* store.getEvent(calendarId, change.uid);

        if (stored.version !== change.version) return yield* stale;
        const { event, overrides } = stored.value;
        const series = !!event.rrule;
        const single = change.scope === "this";

        if (
          event.rdates ||
          event.exdates ||
          series !== (change.scope !== undefined) ||
          single !== (change.recurrenceId !== undefined) ||
          (!single && overrides.length) ||
          ("event" in change && change.event.rrule && change.scope !== "series")
        )
          return yield* blocked;
        const items = yield* store.listRemoteItems(calendarId);

        const masters = items.filter(
          (item) =>
            item.uid === change.uid && item.recurrenceKey === null && item.id === item.seriesId,
        );

        const [master] = masters;

        if (!master?.etag || masters.length !== 1) return yield* blocked;

        const children = items.filter(
          (item) => item.seriesId === master.id && item.id !== master.id,
        );

        if (!single && children.length) return yield* blocked;

        let destination: Pick<
          Exclude<GoogleMutation, { method: "POST" }>,
          "id" | "etag" | "series" | "instance"
        > = { id: master.id, etag: master.etag, series };

        if (change.recurrenceId !== undefined) {
          const originalStart = change.recurrenceId;

          const timeZone = Predicate.isTagged(event.start, "ZonedDateTime")
            ? event.start.timeZone
            : calendar.value.timeZone;

          const slot = googleTime(
            originalStart.endsWith("Z") ? { dateTime: originalStart } : { date: originalStart },
            timeZone,
          );

          const key = recurrenceKey(slot);

          if (
            key !== (originalStart.endsWith("Z") ? "instant:" : "date:") + originalStart ||
            Result.isFailure(editOccurrence(event, [], slot, {}, { timeZone })) ||
            overrides.some((entry) => recurrenceKey(entry.recurrenceId) === key && entry.cancelled)
          )
            return yield* stale;

          const found = yield* googleInstance(
            target.id,
            { masterId: master.id, masterEtag: master.etag, originalStart },
            options,
          ).pipe(Effect.provide(authorized), Effect.provideService(HttpClient.HttpClient, http));

          if (found === "unsupported") return yield* blocked;

          const known = children.filter((item) => item.recurrenceKey === key);

          if (
            found === "conflict" ||
            known.length > 1 ||
            known.some((item) => item.id !== found.id || item.etag !== found.etag)
          ) {
            yield* sync(calendarId, row).pipe(Effect.mapError(() => stale));

            return yield* stale;
          }

          destination = found;
        }

        if (series) {
          const checked = yield* sync(calendarId, row);

          if (
            !checked ||
            checked.skipped.length ||
            (yield* store.getEvent(calendarId, change.uid)).version !== change.version
          )
            return yield* stale;

          const current = (yield* store.listRemoteItems(calendarId)).filter(
            (item) => item.seriesId === master.id,
          );

          if (
            current.length !== children.length + 1 ||
            current.some(
              (item) => !items.some((prior) => prior.id === item.id && prior.etag === item.etag),
            )
          )
            return yield* stale;
        }

        mutation =
          "event" in change
            ? { method: "PATCH", ...destination, fields: yield* googleFields(change.event) }
            : { method: "DELETE", ...destination };
      }

      const reviewed = yield* householdCalendars.get(calendarId);

      if (!reviewed.googleWrites || reviewed.googleLinkId !== change.linkId) return yield* blocked;

      const result = yield* mutateGoogleEvent(target.id, mutation, options).pipe(
        Effect.provide(authorized),
        Effect.provideService(HttpClient.HttpClient, http),
        Effect.mapError((error) => {
          if (error.kind === "forbidden" || error.kind === "auth") return blocked;

          if (error.kind === "http" || error.kind === "rateLimited") return error;

          return new GoogleWriteUnconfirmed();
        }),
      );

      if (result === "unsupported") return yield* blocked;
      yield* sync(calendarId, row).pipe(
        Effect.mapError(() => (result === "conflict" ? stale : new GoogleWriteUnconfirmed())),
      );

      if (result === "conflict") return yield* stale;

      const item = (yield* store.listRemoteItems(calendarId)).find(
        (entry) => entry.id === mutation.id,
      );

      if (result === "removed") {
        if (mutation.method === "DELETE" && mutation.instance && "uid" in change) {
          const updated = yield* store
            .getEvent(calendarId, change.uid)
            .pipe(Effect.mapError(() => new GoogleWriteUnconfirmed()));

          const original = mutation.instance.originalStart;
          const key = (original.endsWith("Z") ? "instant:" : "date:") + original;

          if (
            !updated.value.overrides.some(
              (entry) => entry.cancelled && recurrenceKey(entry.recurrenceId) === key,
            )
          )
            return yield* new GoogleWriteUnconfirmed();
        } else if (item !== undefined) return yield* new GoogleWriteUnconfirmed();

        return null;
      }

      if (
        !item?.uid ||
        !result.etag ||
        item.etag !== result.etag ||
        ("uid" in change && item.uid !== change.uid)
      )
        return yield* new GoogleWriteUnconfirmed();

      return yield* store.getEvent(calendarId, item.uid);
    },
    (effect, calendarId) => withPermit(calendarId)(effect).pipe(Effect.ensuring(reschedule)),
  );

  const poll = Effect.fn(function* (calendarId: string, cutoff: string) {
    const row = yield* find(calendarId);

    if (row?.enabled === 1 && row.next_attempt_at !== null && row.next_attempt_at <= cutoff) {
      yield* sync(calendarId, row).pipe(
        Effect.catchTags({
          GoogleCalendarError: () => Effect.void,
          GoogleNotConfigured: () => Effect.void,
          NotFound: () => Effect.void,
        }),
      );
    }
  });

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

  yield* register({
    name: "Google calendars",
    scheduled,
    poll: (calendarId, cutoff) =>
      poll(calendarId, cutoff).pipe(Effect.provideService(CalendarStore, store)),
  });

  return {
    status,
    listAccounts: () => listAccounts().pipe(Effect.orDie),
    connect: (refreshToken: Redacted.Redacted<string>) =>
      connect(refreshToken).pipe(Effect.catchTag("SqlError", Effect.die)),
    disconnect: (accountId: string) =>
      disconnect(accountId).pipe(Effect.catchTag("SqlError", Effect.die)),
    listCalendars: (accountId: string) =>
      calendarsOf(accountId).pipe(Effect.catchTag("SqlError", Effect.die)),
    startAuthorization,
    completeAuthorization: (query: Parameters<typeof completeAuthorization>[0]) =>
      completeAuthorization(query).pipe(Effect.catchTag("SqlError", Effect.die)),
    save,
    setWrites,
    writeEvent: (
      id: string,
      change: typeof GoogleCreate.Type | (typeof GoogleUpdate.Type & { readonly uid: string }),
    ) =>
      write(id, change).pipe(
        Effect.flatMap((value) =>
          value === null ? Effect.fail(new StaleWrite({ id })) : Effect.succeed(value),
        ),
      ),
    deleteEvent: (id: string, change: Removal) => write(id, change).pipe(Effect.asVoid),
    refresh,
  };
});

/** Google accounts, linked Google calendars and their polling. Disabled until a client ID and secret are configured. */
export class GoogleCalendars extends Context.Service<
  GoogleCalendars,
  Effect.Success<typeof makeGoogleCalendars>
>()("@fridgedoor/server/GoogleCalendars") {
  static readonly layer = Layer.effect(GoogleCalendars, makeGoogleCalendars);
}
