import { NodeSyncScheduler } from "../../src/node/sync-driver.ts";
import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, layer } from "@effect/vitest";
import { calendar, event } from "@fridgedoor/calendar/testing";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import {
  GoogleNotConfigured,
  InvalidCalendarRequest,
  ReadOnlyCalendar,
  SubscriptionFeedError,
} from "@fridgedoor/domain/calendar";
import { NotFound } from "@fridgedoor/domain/shared";
import { GoogleRequestFailed } from "@fridgedoor/domain/google";
import { ConfigProvider, Effect, Layer, Logger, Redacted, Tracer } from "effect";
import { SecureRandom } from "effect/crypto";
import { allowed, config, credentials, header, requests } from "../admin/admin-fixture.ts";
import { HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { inspect } from "node:util";
import {
  fakeClientId,
  fakeClientSecret,
  makeFakeGoogle,
  timed,
} from "@fridgedoor/calendar/testing/google";
import { apiLayer } from "../../src/api.ts";
import { layerUrl } from "../../src/node/database.ts";
import { GoogleCalendars } from "../../src/feeds/google-calendars.ts";
import { HouseholdCalendarStore } from "../../src/calendars/store.ts";
import { MemberStore } from "../../src/members/store.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { ics } from "../fake-ics-feed.ts";

const la = "America/Los_Angeles";

const redirectUri = "https://fridgedoor.example.test/api/google/oauth/callback";

const family = "family@group.calendar.google.test";

const pgUrl = process.env["TEST_DATABASE_URL"];

const databases = [
  { dialect: "sqlite", url: ":memory:" },
  ...(pgUrl === undefined ? [] : [{ dialect: "pg", url: pgUrl }]),
];

const configured = {
  GOOGLE_CLIENT_ID: fakeClientId,
  GOOGLE_CLIENT_SECRET: Redacted.value(fakeClientSecret),
  GOOGLE_REDIRECT_URI: redirectUri,
};

const TestServer = (
  url: string,
  prefix: string,
  fake: ReturnType<typeof makeFakeGoogle>,
  logs: string[],
  config: Record<string, string>,
  spans: Tracer.Span[] = [],
) =>
  HttpRouter.serve(apiLayer(NodeSyncScheduler), { disableListenLog: true }).pipe(
    Layer.provide(fake.layer),
    Layer.provide(IcsFeedPolicyLive),
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(config))),
    Layer.provideMerge(layerUrl(url, prefix)),
    Layer.provideMerge(NodeHttpServer.layerTest),
    Layer.provide(
      Layer.succeed(
        Tracer.Tracer,
        Tracer.make({
          span: (options) => {
            const span = new Tracer.NativeSpan(options);
            spans.push(span);

            return span;
          },
        }),
      ),
    ),
    Layer.provide(
      Logger.layer([Logger.make(({ message }) => logs.push(inspect(message, { depth: 10 })))]),
    ),
  );

describe.each(databases)("Google API ($dialect)", ({ url }) => {
  const sharing = makeFakeGoogle();
  const primary = "owner@example.test";
  const second = "classes@example.test";
  const sharedPrimary = "other-parent@example.test";
  sharing.addCalendar(sharedPrimary, { primary: false, secondary: false, timeZone: la });
  sharing.addCalendar(primary, { primary: true, timeZone: la });
  sharing.addCalendar(family, { timeZone: la });
  sharing.addCalendar(second, { timeZone: la });
  layer(TestServer(url, "google_sharing_", sharing, [], { ...configured, ...config }))((it) => {
    it.effect(
      "grants each secondary calendar independently and invalidates old links on reconnect",
      () =>
        Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);
          const send = yield* requests;

          const connect = () =>
            client.google.connect({ payload: { refreshToken: sharing.issueRefreshToken() } });

          const account = yield* connect();

          const link = (id: string) =>
            client.calendars.create({
              payload: {
                value: calendar({ id: SecureRandom.uuidV4Unsafe(), name: "Shared", timeZone: la }),
                ownerId: null,
                source: "google",
                google: { accountId: account.id, calendarId: id },
              },
            });

          const first = yield* link(family);
          const other = yield* link(second);
          const personal = yield* link(primary);
          const shared = yield* link(sharedPrimary);

          const access = (cal: typeof first, enabled = true) =>
            HttpClientRequest.put(`/api/calendars/${cal.value.id}/google-writes`).pipe(
              HttpClientRequest.bodyJsonUnsafe({
                linkId: cal.googleLinkId,
                accountUpdatedAt: cal.googleAccountUpdatedAt,
                enabled,
              }),
            );

          const read = (cal: typeof first) =>
            client.calendars.get({ params: { calendarId: cal.value.id } });

          assert.isUndefined(first.googleWrites);
          assert.equal(first.googleAccountUpdatedAt, account.updatedAt);
          assert.equal((yield* send(access(first), header)).status, 401);
          assert.equal((yield* send(access(first), credentials)).status, 403);
          assert.equal(
            (yield* send(access(first), { ...allowed, origin: "https://other.example.test" }))
              .status,
            403,
          );
          assert.equal((yield* send(access(personal), allowed)).status, 403);
          sharing.setRole("reader");
          assert.equal((yield* send(access(first), allowed)).status, 403);
          sharing.setRole("writer");
          assert.equal((yield* send(access(shared), allowed)).status, 403);
          assert.isUndefined((yield* read(shared)).googleWrites);
          assert.equal((yield* send(access(first), allowed)).status, 200);
          assert.equal((yield* send(access(first), allowed)).status, 409);
          const granted = yield* read(first);
          assert.isTrue(granted.googleWrites);
          assert.notEqual(granted.googleLinkId, first.googleLinkId);
          assert.isUndefined((yield* read(other)).googleWrites);
          assert.equal((yield* send(access(other), allowed)).status, 200);
          const alsoGranted = yield* read(other);
          assert.isTrue(alsoGranted.googleWrites);
          sharing.setRole("reader");
          assert.equal((yield* send(access(granted, false), allowed)).status, 200);
          assert.isUndefined((yield* read(first)).googleWrites);
          assert.isTrue((yield* read(other)).googleWrites);
          sharing.setRole("owner");
          yield* connect();
          assert.isUndefined((yield* read(other)).googleWrites);
          assert.equal((yield* send(access(alsoGranted), allowed)).status, 409);
          assert.isEmpty(sharing.committed);
        }),
    );
  });

  const fake = makeFakeGoogle();
  const logs: string[] = [];
  const spans: Tracer.Span[] = [];
  const responses: string[] = [];

  fake.addCalendar("ada@example.test", { summary: "Ada", timeZone: la, primary: true });
  fake.addCalendar(family, { summary: "Family", timeZone: la });
  fake.putEvent(family, {
    id: "dentist",
    iCalUID: "dentist@google.com",
    status: "confirmed",
    summary: "Dentist",
    start: timed("2026-03-04T09:00:00-08:00", la),
    end: timed("2026-03-04T10:00:00-08:00", la),
  });

  const record = <A>(value: A) => {
    responses.push(JSON.stringify(value) ?? "", inspect(value, { depth: 10 }));

    return value;
  };

  const assertNoSecrets = () => {
    const output = [...responses, ...logs].join("\n");
    assert.isNotEmpty(logs);
    assert.isNotEmpty(fake.secrets());

    for (const secret of fake.secrets()) assert.notInclude(output, secret);
  };

  layer(TestServer(url, "google_api_calendar_", fake, logs, configured, spans))((it) => {
    it.effect("connects accounts and lists calendars without returning refresh tokens", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);

        assert.deepEqual(record(yield* client.google.status()), { enabled: true, webFlow: true });

        const account = record(
          yield* client.google.connect({ payload: { refreshToken: fake.issueRefreshToken() } }),
        );

        assert.equal(account.email, "ada@example.test");

        const again = record(
          yield* client.google.connect({ payload: { refreshToken: fake.issueRefreshToken() } }),
        );

        assert.equal(again.id, account.id);
        assert.deepEqual(record(yield* client.google.listAccounts()), [again]);

        const calendars = record(
          yield* client.google.listCalendars({ params: { accountId: account.id } }),
        );

        assert.sameMembers(
          calendars.map(({ id, primary }) => `${id} ${primary}`),
          ["ada@example.test true", `${family} false`],
        );

        assert.isTrue(calendars.some((cal) => cal.id === family && cal.secondary));
        assert.isFalse(calendars.some((cal) => cal.primary && cal.secondary));
        assert.notInclude(JSON.stringify(calendars), "secondary-owner@example.test");

        const revoked = fake.issueRefreshToken();
        fake.revoke(revoked);

        const rejected = record(
          yield* client.google.connect({ payload: { refreshToken: revoked } }).pipe(Effect.flip),
        );

        assert.instanceOf(rejected, GoogleRequestFailed);
        assert.include(rejected.message, "7 days");

        const raw = yield* client.google.connect({
          payload: { refreshToken: revoked },
          responseMode: "response-only",
        });

        assert.equal(raw.status, 422);
        record(yield* raw.text);

        assert.instanceOf(
          yield* client.google
            .listCalendars({ params: { accountId: "missing" } })
            .pipe(Effect.flip),
          NotFound,
        );

        assertNoSecrets();
      }),
    );

    it.effect("syncs a read-only Google calendar and stops when the account is removed", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);

        const account = yield* client.google.connect({
          payload: { refreshToken: fake.issueRefreshToken() },
        });

        const calendarId = SecureRandom.uuidV4Unsafe();
        const params = { calendarId };

        const payload = {
          value: calendar({ id: calendarId, name: "Family", timeZone: la }),
          source: "google" as const,
          ownerId: null,
          google: { accountId: account.id, calendarId: family },
        };

        const missing = yield* client.calendars
          .create({
            payload: { ...payload, google: { accountId: account.id, calendarId: "nope" } },
          })
          .pipe(Effect.flip);

        assert.instanceOf(missing, SubscriptionFeedError);
        assert.equal(missing.message, "Google Calendar could not find the calendar");
        assert.instanceOf(yield* client.calendars.get({ params }).pipe(Effect.flip), NotFound);

        const { google: _google, ...unlinked } = payload;

        assert.instanceOf(
          yield* client.calendars.create({ payload: unlinked }).pipe(Effect.flip),
          InvalidCalendarRequest,
        );
        assert.instanceOf(
          yield* client.calendars
            .create({
              payload: { ...payload, google: { accountId: "missing", calendarId: family } },
            })
            .pipe(Effect.flip),
          InvalidCalendarRequest,
        );

        const created = record(yield* client.calendars.create({ payload }));
        assert.deepEqual(created.google, payload.google);
        assert.equal(created.sync?.pollIntervalSeconds, 300);
        assert.isString(created.sync?.lastSyncAt);
        assert.isString(created.sync?.nextAttemptAt);

        const entry = yield* client.events.get({
          params: { calendarId, uid: "dentist@google.com" },
        });

        assert.equal(entry.value.event.title, "Dentist");

        const forbidden = yield* Effect.all([
          client.events
            .create({ params, payload: { event: event({ calendarId }), overrides: [] } })
            .pipe(Effect.flip),
          client.events
            .remove({
              params: { calendarId, uid: "dentist@google.com" },
              query: { version: entry.version },
            })
            .pipe(Effect.flip),
          client.calendars
            .importIcs({ params, query: { version: created.version }, payload: ics() })
            .pipe(Effect.flip),
        ]);

        for (const failure of forbidden) {
          assert.deepEqual(failure, new ReadOnlyCalendar({ id: calendarId }));
        }

        fake.putEvent(family, {
          id: "piano",
          iCalUID: "piano@google.com",
          status: "confirmed",
          summary: "Piano",
          start: timed("2026-03-05T16:00:00-08:00", la),
          end: timed("2026-03-05T17:00:00-08:00", la),
        });

        const refreshed = record(yield* client.calendars.refresh({ params }));
        assert.notEqual(refreshed.version, created.version);
        assert.sameMembers(
          (yield* client.events.list({ params })).map(({ value }) => value.event.title),
          ["Dentist", "Piano"],
        );

        const tokenRequest = fake.requests
          .filter(({ path }) => path.endsWith("/events"))
          .at(-1)?.params;

        assert.isString(tokenRequest?.get("syncToken"));

        const updated = record(
          yield* client.calendars.update({
            params,
            payload: {
              ...payload,
              value: { ...payload.value, name: "Renamed" },
              version: refreshed.version,
              pollIntervalSeconds: 120,
              enabled: false,
            },
          }),
        );

        assert.equal(updated.value.name, "Renamed");
        assert.equal(updated.sync?.pollIntervalSeconds, 120);
        assert.isFalse(updated.sync?.enabled);
        assert.isNull(updated.sync?.nextAttemptAt);

        assert.instanceOf(
          yield* client.calendars
            .update({
              params,
              payload: {
                ...payload,
                google: { accountId: account.id, calendarId: "ada@example.test" },
                version: updated.version,
              },
            })
            .pipe(Effect.flip),
          InvalidCalendarRequest,
        );
        assert.instanceOf(
          yield* client.calendars
            .update({ params, payload: { ...payload, source: "local", version: updated.version } })
            .pipe(Effect.flip),
          InvalidCalendarRequest,
        );

        const local = yield* client.calendars.create({
          payload: {
            value: calendar({ id: SecureRandom.uuidV4Unsafe() }),
            source: "local",
            ownerId: null,
          },
        });

        assert.instanceOf(
          yield* client.calendars
            .update({
              params: { calendarId: local.value.id },
              payload: { ...local, source: "google", google: payload.google },
            })
            .pipe(Effect.flip),
          InvalidCalendarRequest,
        );

        yield* client.calendars.remove({
          params: { calendarId: local.value.id },
          query: { version: local.version },
        });

        yield* client.google.disconnect({ params: { accountId: account.id } });
        assert.instanceOf(
          yield* client.google.disconnect({ params: { accountId: account.id } }).pipe(Effect.flip),
          NotFound,
        );

        const orphaned = record(yield* client.calendars.get({ params }));
        assert.equal(orphaned.source, "google");
        assert.isUndefined(orphaned.google);
        assert.isUndefined(orphaned.sync);
        assert.instanceOf(
          yield* client.calendars.refresh({ params }).pipe(Effect.flip),
          InvalidCalendarRequest,
        );
        assert.lengthOf(yield* client.events.list({ params }), 2);

        const renamed = yield* client.calendars.update({
          params,
          payload: {
            ...unlinked,
            value: { ...unlinked.value, name: "Orphaned" },
            version: orphaned.version,
          },
        });

        assert.equal(renamed.value.name, "Orphaned");
        assert.isUndefined(renamed.google);

        const replacement = yield* client.google.connect({
          payload: { refreshToken: fake.issueRefreshToken() },
        });

        fake.dropEvent(family, "piano");

        const relinked = record(
          yield* client.calendars.update({
            params,
            payload: {
              ...payload,
              google: { accountId: replacement.id, calendarId: family },
              version: renamed.version,
            },
          }),
        );

        assert.deepEqual(relinked.google, { accountId: replacement.id, calendarId: family });
        assert.deepEqual(
          (yield* client.events.list({ params })).map(({ value }) => value.event.title),
          ["Dentist"],
        );

        yield* client.calendars.remove({ params, query: { version: relinked.version } });
        yield* client.google.disconnect({ params: { accountId: replacement.id } });
        assertNoSecrets();
      }),
    );

    it.effect("completes the web redirect flow with state and PKCE", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);

        const start = Effect.map(
          client.google.startAuthorization({ payload: { loginHint: "ada@example.test" } }),
          ({ authorizationUrl }) => new URL(authorizationUrl).searchParams,
        );

        const first = yield* start;
        assert.equal(first.get("redirect_uri"), redirectUri);
        assert.equal(first.get("code_challenge_method"), "S256");
        assert.equal(first.get("access_type"), "offline");
        assert.equal(first.get("login_hint"), "ada@example.test");

        const state = first.get("state") ?? "";

        const code = fake.authorize({
          challenge: first.get("code_challenge") ?? "",
          redirectUri,
        });

        const spanStart = spans.length;
        const page = record(yield* client.google.completeAuthorization({ query: { code, state } }));

        assert.equal(page, "Connected Google account ada@example.test. You can close this tab.");

        assert.instanceOf(
          yield* client.google.completeAuthorization({ query: { code, state } }).pipe(Effect.flip),
          InvalidCalendarRequest,
        );

        const callbacks = spans
          .slice(spanStart)
          .filter(
            (span) =>
              span.kind === "server" &&
              span.attributes.get("url.path") === "/api/google/oauth/callback",
          );

        assert.deepEqual(
          callbacks.map((span) => span.attributes.get("http.response.status_code")),
          [200, 400],
        );

        for (const { attributes } of callbacks) {
          for (const key of ["url.full", "url.query"]) {
            const captured = String(attributes.get(key));
            assert.include(captured, "code=");
            assert.include(captured, "state=");
            assert.notInclude(captured, code);
            assert.notInclude(captured, state);
          }
        }

        const denied = (yield* start).get("state") ?? "";

        assert.instanceOf(
          yield* client.google
            .completeAuthorization({ query: { state: denied, error: "access_denied" } })
            .pipe(Effect.flip),
          InvalidCalendarRequest,
        );

        const stale = yield* start;

        const wrongCode = yield* client.google
          .completeAuthorization({
            query: {
              state: stale.get("state") ?? "",
              code: fake.authorize({ challenge: "not-the-challenge", redirectUri }),
            },
          })
          .pipe(Effect.flip);

        assert.instanceOf(wrongCode, GoogleRequestFailed);

        const [account] = yield* client.google.listAccounts();

        if (account !== undefined)
          yield* client.google.disconnect({ params: { accountId: account.id } });

        assertNoSecrets();
      }),
    );
  });

  layer(TestServer(url, "google_off_calendar_", fake, [], {}))((it) => {
    it.effect("disables Google features without a client ID and secret", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);

        assert.deepEqual(yield* client.google.status(), { enabled: false, webFlow: false });
        assert.instanceOf(
          yield* client.google
            .connect({ payload: { refreshToken: Redacted.make("anything") } })
            .pipe(Effect.flip),
          GoogleNotConfigured,
        );
        assert.instanceOf(
          yield* client.google.startAuthorization({ payload: {} }).pipe(Effect.flip),
          GoogleNotConfigured,
        );
        assert.deepEqual(yield* client.google.listAccounts(), []);
      }),
    );

    it.effect(
      "returns HTTP 503 for create and refresh when Google OAuth configuration is missing",
      () =>
        Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);

          const seed = GoogleCalendars.layer.pipe(
            Layer.provide([
              NodeSyncScheduler,
              HouseholdCalendarStore.layer,
              MemberStore.layer,
              fake.layer,
              IcsFeedPolicyLive,
            ]),
            Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(configured))),
          );

          const { existing, payload } = yield* Effect.gen(function* () {
            const google = yield* GoogleCalendars;
            const account = yield* google.connect(fake.issueRefreshToken());

            const payload = {
              value: calendar({ id: SecureRandom.uuidV4Unsafe(), timeZone: la }),
              source: "google" as const,
              ownerId: null,
              google: { accountId: account.id, calendarId: family },
            };

            const existing = yield* google.save({ ...payload, enabled: false });

            return { existing, payload };
          }).pipe(Effect.provide(seed));

          const create = yield* client.calendars.create({
            payload: { ...payload, value: { ...payload.value, id: SecureRandom.uuidV4Unsafe() } },
            responseMode: "response-only",
          });

          const params = { calendarId: existing.value.id };

          const refresh = yield* client.calendars.refresh({
            params,
            responseMode: "response-only",
          });

          assert.deepEqual([create.status, refresh.status], [503, 503]);

          for (const response of [create, refresh]) {
            assert.include(yield* response.text, "GoogleNotConfigured");
          }

          yield* client.calendars.remove({ params, query: { version: existing.version } });
          yield* client.google.disconnect({ params: { accountId: payload.google.accountId } });
        }),
    );
  });
});
