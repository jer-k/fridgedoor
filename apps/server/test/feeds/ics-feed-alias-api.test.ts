import { assert, describe, it } from "@effect/vitest";
import { CalendarStore } from "@fridgedoor/calendar/sql";
import { calendar } from "@fridgedoor/calendar/testing";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { InvalidCalendarRequest, SubscriptionFeedError } from "@fridgedoor/domain/calendar";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import { ConfigProvider, Context, Effect, Layer, Logger, Queue, Stream } from "effect";
import { FetchHttpClient, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { SqlClient, Statement } from "effect/sql";
import { apiLayer } from "../../src/api.ts";
import { WorkerFeedPolicy } from "../../src/cloudflare/feed-policy.ts";
import { subscriptionsTable } from "../../src/migrations/index.ts";
import { layerUrl } from "../../src/node/database.ts";
import { NodeIcsFeedAliases } from "../../src/node/ics-feed-aliases.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { ics, makeFakeFeed, vevent } from "../fake-ics-feed.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const aliasId = "a8a8ebc0-9c9f-46c4-8ca4-c2a3c834023a";

const unknownId = "57d50bb1-9ba7-48d9-a720-b32fc9f48f32";

const label = "Family Calendar";

const secret = "synthetic-alias-k7d19";

const url = `https://calendar.example.test/private/${secret}.ics?key=${secret}`;

const origin = "http://household.example.test";

const aliasPath = `/api/ics-feed-aliases/${aliasId}/subscription`;

const input = { params: { aliasId }, payload: { ownerId: null } };

const config = (address = url) => ({
  FRIDGEDOOR_PRIVATE_ICS_ALIASES_ENABLED: "true",
  FRIDGEDOOR_PRIVATE_ICS_ALIASES: JSON.stringify([{ id: aliasId, label, url: address }]),
});

const databaseLayer = layerUrl(":memory:");

const postgresUrl = process.env["TEST_DATABASE_URL"];

const databases = [
  { dialect: "SQLite", postgres: undefined },
  ...(postgresUrl === undefined ? [] : [{ dialect: "Postgres", postgres: postgresUrl }]),
];

const start = Effect.fn(function* (
  database: Context.Context<Layer.Success<typeof databaseLayer>>,
  fake: ReturnType<typeof makeFakeFeed>,
  settings: Readonly<Record<string, string>> = config(),
  worker = false,
) {
  let reschedules = 0;

  const scheduler = yield* Layer.build(
    SyncScheduler.layer({
      concurrency: 2,
      start: () => Effect.void,
      reschedule: () =>
        Effect.sync(() => {
          reschedules++;
        }),
    }),
  );

  const logs: string[] = [];

  const logging = Logger.layer([Logger.map(Logger.formatJson, (line) => logs.push(line))]);

  const logContext = yield* Layer.build(logging);

  const platform = Layer.mergeAll(
    Layer.succeedContext(database),
    Layer.succeedContext(scheduler),
    worker ? WorkerFeedPolicy : IcsFeedPolicyLive,
    fake.layer,
  );

  const server = HttpRouter.toWebHandler(
    apiLayer(platform).pipe(
      Layer.provide(worker ? Layer.empty : NodeIcsFeedAliases),
      Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(settings))),
      Layer.provide(logging),
    ),
  );

  yield* Effect.addFinalizer(() => Effect.promise(server.dispose));
  yield* Effect.promise(server.ready);

  const send: typeof fetch = (resource, init) =>
    server.handler(new Request(resource, init), logContext);

  const client = yield* HttpApiClient.make(FridgedoorApi, { baseUrl: origin }).pipe(
    Effect.provide(
      FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch, send))),
    ),
  );

  return {
    client,
    logs,
    scheduler: Context.get(scheduler, SyncScheduler),
    reschedules: () => reschedules,
    request: (path: string, init?: RequestInit) =>
      Effect.promise(() => send(new URL(path, origin), init)),
  };
});

describe.each(databases)("private ICS aliases on $dialect", ({ postgres }) => {
  const buildDatabase =
    postgres === undefined
      ? Layer.build(databaseLayer)
      : isolatedPostgresUrl(postgres).pipe(
          Effect.flatMap((address) => Layer.build(layerUrl(address))),
        );

  it.effect(
    "creates once, preserves initial request identity, and supports ordinary ownership edits",
    () =>
      Effect.gen(function* () {
        const database = yield* buildDatabase;
        const fake = makeFakeFeed();
        fake.replies.set(url, {
          kind: "snapshot",
          etag: secret,
          body: ics(
            `URL:${url}`,
            "X-EXPLICIT:synthetic-export.k9",
            vevent("meeting", "Planning", `X-FEED-TOKEN:${secret}`),
          ),
        });

        const { client, logs, request } = yield* start(database, fake, {
          ...config(),
          FRIDGEDOOR_PRIVATE_ICS_ALIASES: JSON.stringify([
            {
              id: aliasId,
              label,
              url: url.replace("https:", "webcal:"),
              secretTokens: ["synthetic-export.k9"],
            },
          ]),
        });

        assert.deepEqual(yield* client.icsFeedAliases.list(), [{ id: aliasId, label }]);
        assert.isEmpty(fake.requests);

        const unknownOwner = yield* client.icsFeedAliases
          .subscribe({
            ...input,
            payload: { ownerId: "unknown-member" },
          })
          .pipe(Effect.flip);

        assert.instanceOf(unknownOwner, NotFound);
        assert.isEmpty(fake.requests);

        const owner = yield* client.members.create({
          payload: { id: "owner", name: "Owner", colour: "#808080" },
        });

        const store = Context.get(database, CalendarStore);
        const changes = yield* store.changes.pipe(Stream.toQueue({ capacity: 8 }));

        assert.equal(yield* Queue.take(changes), "ready");

        const owned = { ...input, payload: { ownerId: owner.id } };

        const [created, retried] = yield* Effect.all(
          [
            client.icsFeedAliases.subscribe(owned),
            client.icsFeedAliases.subscribe({
              ...owned,
              payload: { ...owned.payload, timeZone: "UTC" },
            }),
          ],
          { concurrency: "unbounded" },
        );

        assert.deepEqual(retried, created);
        assert.equal(created.source, "ics");
        assert.equal(created.ownerId, owner.id);
        assert.equal(created.value.name, label);
        assert.equal(fake.requests.length, 1);
        assert.equal(fake.requests[0]?.url, url);
        assert.equal(yield* Queue.take(changes), "changed");

        const params = { calendarId: created.value.id };
        const state = yield* store.getSyncState(params.calendarId);
        assert.isNull(state?.value.effectiveUrl);
        assert.isNull(state?.value.etag);
        const sql = Context.get(database, SqlClient.SqlClient);

        const [row] = yield* sql<{ readonly url: string }>`
        SELECT url FROM ${sql(subscriptionsTable)} WHERE calendar_id = ${params.calendarId}
      `;

        assert.match(row?.url ?? "", /^ics-alias:[a-f0-9]{64}$/);

        const exported = yield* request(`/api/calendars/${params.calendarId}/feed.ics`);
        const body = yield* Effect.promise(() => exported.text());
        assert.equal(exported.status, 200);
        assert.include(body, "SUMMARY:Planning");
        assert.notInclude(body, secret);
        assert.notInclude(body, "X-EXPLICIT");
        assert.notInclude(JSON.stringify(yield* client.calendars.list()), secret);
        assert.include(logs.join("\n"), "Sent HTTP response");
        assert.notInclude(logs.join("\n"), secret);

        const current = yield* client.calendars.update({
          params,
          payload: { value: created.value, source: "ics", ownerId: null, version: created.version },
        });

        assert.isNull(current.ownerId);
        assert.deepEqual(yield* client.icsFeedAliases.subscribe(owned), current);
        assert.instanceOf(
          yield* client.icsFeedAliases.subscribe(input).pipe(Effect.flip),
          Conflict,
        );
        assert.instanceOf(
          yield* client.icsFeedAliases
            .subscribe({ ...owned, payload: { ...owned.payload, timeZone: "America/Los_Angeles" } })
            .pipe(Effect.flip),
          Conflict,
        );
        assert.instanceOf(
          yield* client.calendars
            .update({
              params,
              payload: {
                value: current.value,
                source: "ics",
                ownerId: null,
                version: current.version,
                url,
              },
            })
            .pipe(Effect.flip),
          InvalidCalendarRequest,
        );
        assert.equal(fake.requests.length, 1);
      }),
  );

  it.effect("checks allowlisted destinations and redirects and rolls back unsafe snapshots", () =>
    Effect.gen(function* () {
      const database = yield* buildDatabase;
      const fake = makeFakeFeed();
      const allowed = "http://127.0.0.1/synthetic-feed.ics";
      const blocked = `http://10.0.0.1/${secret}.ics`;
      const first = yield* start(database, fake, config(blocked));
      assert.instanceOf(
        yield* first.client.icsFeedAliases.subscribe(input).pipe(Effect.flip),
        SubscriptionFeedError,
      );
      assert.isEmpty(fake.requests);

      const { client, request, logs } = yield* start(database, fake, {
        ...config(allowed),
        CALENDAR_ALLOWED_HOSTS: "127.0.0.1",
      });

      fake.replies.set(allowed, { kind: "redirect", location: blocked });

      const redirect = yield* request(aliasPath, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input.payload),
      });

      assert.equal(redirect.status, 422);
      assert.notInclude(yield* Effect.promise(() => redirect.text()), secret);
      assert.deepEqual(
        fake.requests.map(({ url }) => url),
        [allowed],
      );
      assert.deepEqual(yield* client.calendars.list(), []);

      fake.replies.set(allowed, {
        kind: "snapshot",
        etag: '"1"',
        body: ics(vevent("meeting", "Planning", "DESCRIPTION:Echo /synthetic-feed.ics")),
      });
      const unsafe = yield* client.icsFeedAliases.subscribe(input).pipe(Effect.flip);
      assert.instanceOf(unsafe, SubscriptionFeedError);
      assert.deepEqual(yield* client.calendars.list(), []);
      assert.notInclude(logs.join("\n"), "synthetic-feed.ics");

      fake.replies.set(allowed, { kind: "snapshot", etag: '"2"', body: ics() });
      assert.equal((yield* client.icsFeedAliases.subscribe(input)).source, "ics");
    }),
  );

  it.effect(
    "resolves a rotated alias, suspends polling on removal, and lets raw subscriptions keep working",
    () =>
      Effect.gen(function* () {
        const database = yield* buildDatabase;
        const fake = makeFakeFeed();
        const first = yield* start(database, fake);
        fake.replies.set(url, {
          kind: "snapshot",
          etag: '"1"',
          body: ics(vevent("old", "Old event")),
        });
        const created = yield* first.client.icsFeedAliases.subscribe(input);
        const params = { calendarId: created.value.id };
        const rotatedUrl = "https://calendar.example.test/rotated/synthetic-key.ics";
        const rotated = yield* start(database, fake, config(rotatedUrl));
        fake.replies.set(rotatedUrl, {
          kind: "snapshot",
          etag: '"1"',
          body: ics(vevent("new", "New event")),
        });

        assert.deepEqual(yield* rotated.client.icsFeedAliases.subscribe(input), created);
        assert.equal(fake.requests.length, 1);
        const sql = Context.get(database, SqlClient.SqlClient);

        yield* sql`
          UPDATE ${sql(subscriptionsTable)} SET next_attempt_at = '1969-01-01T00:00:00.000Z'
          WHERE calendar_id = ${params.calendarId}
        `;
        assert.isNumber(yield* rotated.scheduler.runStep);
        const refreshed = yield* rotated.client.calendars.get({ params });
        assert.equal(refreshed.value.id, created.value.id);
        assert.notEqual(refreshed.version, created.version);
        assert.deepEqual(
          fake.requests.map(({ url, etag }) => [url, etag]),
          [
            [url, undefined],
            [rotatedUrl, undefined],
          ],
        );
        const events = yield* rotated.client.events.list({ params });
        assert.deepEqual(
          events.map(({ value }) => value.event.uid),
          ["new"],
        );
        const manuallyRefreshed = yield* rotated.client.calendars.refresh({ params });
        assert.equal(manuallyRefreshed.version, refreshed.version);
        assert.equal(manuallyRefreshed.ownerId, refreshed.ownerId);

        const removed = yield* start(database, fake, {
          ...config(),
          FRIDGEDOOR_PRIVATE_ICS_ALIASES: "[]",
        });

        assert.deepEqual(yield* removed.client.icsFeedAliases.list(), []);
        const unavailable = yield* removed.client.calendars.get({ params });
        assert.equal(unavailable.sync?.lastError, "Private ICS feed alias is unavailable");
        assert.isNull(unavailable.sync?.nextAttemptAt);
        assert.isTrue(unavailable.sync?.enabled);
        assert.equal(unavailable.sync?.lastSyncAt, manuallyRefreshed.sync?.lastSyncAt);
        assert.equal(unavailable.version, refreshed.version);
        assert.deepEqual(yield* removed.client.calendars.list(), [unavailable]);
        assert.instanceOf(
          yield* removed.client.icsFeedAliases.subscribe(input).pipe(Effect.flip),
          NotFound,
        );
        assert.instanceOf(
          yield* removed.client.calendars.refresh({ params }).pipe(Effect.flip),
          SubscriptionFeedError,
        );
        assert.isNull(yield* removed.scheduler.runStep);
        assert.equal(removed.reschedules(), 0);
        assert.equal(fake.requests.length, 3);
        assert.deepEqual(yield* removed.client.events.list({ params }), events);

        const restored = yield* start(database, fake, config(rotatedUrl));
        const restoredCalendar = yield* restored.client.calendars.get({ params });
        assert.isNull(restoredCalendar.sync?.lastError);
        assert.equal(restoredCalendar.sync?.nextAttemptAt, manuallyRefreshed.sync?.nextAttemptAt);
        assert.isNumber(yield* restored.scheduler.nextDue);
        assert.equal(fake.requests.length, 3);
        yield* restored.client.calendars.remove({ params, query: { version: refreshed.version } });

        const existing = yield* removed.client.calendars.create({
          payload: {
            source: "ics",
            ownerId: null,
            value: calendar({ id: params.calendarId }),
            url,
          },
        });

        assert.equal(existing.source, "ics");
        assert.instanceOf(
          yield* first.client.icsFeedAliases.subscribe(input).pipe(Effect.flip),
          Conflict,
        );
        assert.equal(fake.requests.length, 4);
      }),
  );

  it.effect(
    "fails closed by default, in demo, CI, tests and Workers, and keeps malformed config out of diagnostics",
    () =>
      Effect.gen(function* () {
        const database = yield* buildDatabase;
        const fake = makeFakeFeed();

        for (const settings of [
          { FRIDGEDOOR_PRIVATE_ICS_ALIASES: config().FRIDGEDOOR_PRIVATE_ICS_ALIASES },
          { ...config(), FRIDGEDOOR_DEMO_DATA: "true" },
          { ...config(), CI: "true" },
          { ...config(), NODE_ENV: "test" },
          { ...config(), TEST_WORKER_INDEX: "0" },
        ]) {
          const { client } = yield* start(database, fake, settings);
          assert.deepEqual(yield* client.icsFeedAliases.list(), []);
          assert.instanceOf(
            yield* client.icsFeedAliases.subscribe(input).pipe(Effect.flip),
            NotFound,
          );
        }

        const worker = yield* start(database, fake, config(), true);
        assert.deepEqual(yield* worker.client.icsFeedAliases.list(), []);
        assert.instanceOf(
          yield* worker.client.icsFeedAliases.subscribe(input).pipe(Effect.flip),
          NotFound,
        );

        const active = yield* start(database, fake);
        assert.instanceOf(
          yield* active.client.icsFeedAliases
            .subscribe({ ...input, params: { aliasId: unknownId } })
            .pipe(Effect.flip),
          NotFound,
        );

        for (const setting of [
          `[{${secret}`,
          JSON.stringify([{ id: aliasId, label: url, url }]),
          JSON.stringify([
            { id: aliasId, label, url: `https://account:${secret}@calendar.example.test/feed.ics` },
          ]),
          JSON.stringify([
            { id: aliasId, label, url },
            { id: aliasId, label, url },
          ]),
        ]) {
          const { client, logs } = yield* start(database, fake, {
            ...config(),
            FRIDGEDOOR_PRIVATE_ICS_ALIASES: setting,
          });

          assert.deepEqual(yield* client.icsFeedAliases.list(), []);
          assert.instanceOf(
            yield* client.icsFeedAliases.subscribe(input).pipe(Effect.flip),
            NotFound,
          );
          assert.include(logs.join("\n"), "configuration is invalid");
          assert.notInclude(logs.join("\n"), secret);
        }

        assert.isEmpty(fake.requests);
      }),
  );

  it.effect("schedules at the 100-alias limit with one bind for the registry", () =>
    Effect.gen(function* () {
      const database = yield* buildDatabase;
      const fake = makeFakeFeed();
      fake.replies.set(url, { kind: "snapshot", etag: '"1"', body: ics() });

      const aliases = Array.from({ length: 99 }, (_, index) => ({
        id: `a8a8ebc0-9c9f-46c4-8ca4-${String(index).padStart(12, "0")}`,
        label,
        url,
      }));

      const app = yield* start(database, fake, {
        ...config(),
        FRIDGEDOOR_PRIVATE_ICS_ALIASES: JSON.stringify([...aliases, { id: aliasId, label, url }]),
      });

      assert.lengthOf(yield* app.client.icsFeedAliases.list(), 100);
      yield* app.client.icsFeedAliases.subscribe(input);

      const bindings: number[] = [];

      const collect: Statement.Transformer = (statement) =>
        Effect.sync(() => {
          const [query, parameters] = statement.compile();

          if (query.includes(subscriptionsTable)) bindings.push(parameters.length);

          return statement;
        });

      const next = yield* app.scheduler.nextDue.pipe(
        Effect.provideService(Statement.CurrentTransformer, collect),
      );

      assert.isNumber(next);
      assert.deepEqual(bindings, [4]);
    }),
  );
});
