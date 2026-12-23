import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { calendar, event, utc } from "@fridgedoor/calendar/testing";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { defaultReminderOptions } from "@fridgedoor/domain/reminders";
import { OnceSchedule } from "@fridgedoor/domain/tasks";
import { PushEndpoint } from "@fridgedoor/domain/web-push";
import { ConfigProvider, Effect, Layer, Queue, Redacted, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { TestClock } from "effect/testing";
import { generateVAPIDKeys } from "web-push";
import { apiLayer } from "../../src/api.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { configurePush } from "../../src/node/web-push.ts";
import { PushProvider, type Delivery } from "../../src/push/provider.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const scheduler = SyncScheduler.layer({
  concurrency: 2,
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

const uuid = SecureRandom.uuidV4Unsafe;

const config = {
  FRIDGEDOOR_ADMIN_EMAIL: "admin@example.test",
  FRIDGEDOOR_ADMIN_PASSWORD: "synthetic-password",
};

const header = { "x-fridgedoor-admin": "1" };

const client = (headers: Record<string, string>) =>
  HttpApiClient.make(FridgedoorApi, {
    transformClient: HttpClient.mapRequest(HttpClientRequest.setHeaders(headers)),
  });

const { publicKey, privateKey } = generateVAPIDKeys();

const timeZone = "UTC";

const endpoint = "https://web.push.apple.com/synthetic-subscription";

const subscription = Redacted.make({
  endpoint,
  p256dh: generateVAPIDKeys().publicKey,
  auth: "a".repeat(22),
});

const pair = Effect.gen(function* () {
  const { displayPairing, webPush, reminders, tasks } = yield* client(header);

  const { namedDisplays } = yield* client({
    ...header,
    authorization: "Basic " + btoa("admin@example.test:synthetic-password"),
  });

  const initial = { id: uuid(), token: Redacted.make("a".repeat(64)) };
  const { code } = yield* displayPairing.start({ payload: { ...initial, rotate: false } });
  const { linkId } = yield* namedDisplays.approve({ payload: { code, name: "Phone" } });
  const proof = { ...initial, linkId };
  const payload = { ...proof, timeZone, publicKey, subscription, revision: null };

  return { proof, payload, webPush, reminders, tasks, displayPairing, namedDisplays };
});

const setup = Effect.fnUntraced(function* (url: string) {
  const wake = yield* Queue.unbounded<void>();
  const idle = yield* Queue.unbounded<void>();
  const poll = Effect.andThen(Queue.offer(wake, undefined), Queue.take(idle));
  const sent: string[] = [];
  const ttls: number[] = [];
  const replies: Delivery[] = [];

  const transport = Layer.succeed(PushProvider, {
    publicKey,
    nextPoll: Effect.andThen(Queue.offer(idle, undefined), Queue.take(wake)),
    send: (sub, kind, ttl) =>
      Effect.sync(() => {
        assert.equal(sub.endpoint, endpoint);
        assert.isAtMost(ttl, 60);
        sent.push(kind);
        ttls.push(ttl);

        return replies.shift() ?? "accepted";
      }),
  });

  const server = HttpRouter.serve(apiLayer(scheduler, undefined, undefined, transport), {
    disableListenLog: true,
    disableLogger: true,
  }).pipe(
    Layer.provide([IcsFeedPolicyLive, layerUrl(url)]),
    Layer.provideMerge(NodeHttpServer.layerTest),
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(config))),
  );

  return { server, sent, ttls, replies, poll, started: Queue.take(idle) };
});

it.effect(
  "opts in only on private Node and derives a matching public key without exposing the secret",
  () =>
    Effect.gen(function* () {
      const settings = {
        FRIDGEDOOR_VAPID_PRIVATE_KEY: privateKey,
        FRIDGEDOOR_VAPID_SUBJECT: "mailto:admin@example.test",
      };

      const run = (env: Record<string, string>) =>
        configurePush.pipe(Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))));

      assert.isNull(yield* run({}));

      for (const disabled of [
        { CI: "true" },
        { NODE_ENV: "test" },
        { FRIDGEDOOR_DEMO_DATA: "true" },
      ])
        assert.isNull(yield* run({ ...settings, ...disabled }));
      const provider = yield* run(settings);
      assert.equal(provider?.publicKey, publicKey);
      assert.notInclude(JSON.stringify(provider), privateKey);
      assert.notInclude(
        yield* Effect.flip(run({ FRIDGEDOOR_VAPID_PRIVATE_KEY: privateKey })),
        privateKey,
      );
    }),
);

it("accepts only browser push origins and paths", () => {
  const valid = Schema.is(PushEndpoint);

  for (const path of [
    endpoint,
    "https://fcm.googleapis.com/fcm/send/A:b-1",
    "https://updates.push.services.mozilla.com/wpush/v2/abc_DEF",
  ])
    assert.isTrue(valid(path));

  for (const path of [
    "http://web.push.apple.com/x",
    "https://web.push.apple.com@localhost/x",
    "https://web.push.apple.com.example.test/x",
    "https://127.0.0.1/x",
    "https://fcm.googleapis.com:123/fcm/send/foo",
    "https://fcm.googleapis.com/fcm/../other",
    "https://fcm.googleapis.com/v1/projects/example/messages:send",
  ])
    assert.isFalse(valid(path));
});

const pg = process.env["TEST_DATABASE_URL"];

describe.each([
  { dialect: "SQLite", database: Effect.succeed(":memory:") },
  ...(pg ? [{ dialect: "Postgres", database: isolatedPostgresUrl(pg) }] : []),
])("Web Push on $dialect", ({ database }) => {
  it.effect(
    "binds writes and tests to the current proof, link and revision and rate limits test deliveries",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-06-01T09:00:00Z"));
        const { server, sent, replies } = yield* setup(yield* database);
        yield* Effect.gen(function* () {
          const { proof, payload, webPush, displayPairing } = yield* pair;
          const status = webPush.status({ payload: { ...proof, timeZone } });
          assert.deepEqual(yield* status, { publicKey, active: false, revision: null });
          const noHeader = yield* client({});
          assert.equal(
            (yield* Effect.flip(noHeader.webPush.subscribe({ payload })))._tag,
            "AdminForbidden",
          );
          assert.equal(
            (yield* Effect.flip(
              webPush.subscribe({ payload: { ...payload, token: Redacted.make("b".repeat(64)) } }),
            ))._tag,
            "Conflict",
          );
          const { revision } = yield* webPush.subscribe({ payload });
          assert.isNotNull(revision);
          assert.deepEqual(yield* status, { publicKey, active: true, revision });
          assert.equal((yield* Effect.flip(webPush.subscribe({ payload })))._tag, "Conflict");
          const test = webPush.test({ payload: { ...proof, revision } });
          assert.equal((yield* test).result, "accepted");
          assert.equal((yield* test).result, "limited");
          assert.deepEqual(sent, ["test"]);
          const next = yield* webPush.subscribe({ payload: { ...payload, revision } });
          assert.isNotNull(next.revision);
          assert.equal((yield* Effect.flip(test))._tag, "Conflict");
          assert.equal(
            (yield* Effect.flip(webPush.disable({ payload: { ...proof, revision } })))._tag,
            "Conflict",
          );
          yield* TestClock.adjust("1 minute");
          replies.push("expired");
          assert.equal(
            (yield* webPush.test({ payload: { ...proof, revision: next.revision } })).result,
            "expired",
          );
          assert.isFalse((yield* status).active);
          const final = yield* webPush.subscribe({ payload });
          assert.isNotNull(final.revision);
          yield* webPush.disable({ payload: { ...proof, revision: final.revision } });
          assert.isFalse((yield* status).active);
          yield* webPush.subscribe({ payload });
          yield* displayPairing.unlink({ payload: proof });
          assert.equal((yield* Effect.flip(status))._tag, "Conflict");
        }).pipe(Effect.provide(server));
      }),
  );

  it.effect(
    "uses the live inbox, batches chores, respects quiet hours, retries, snooze and unlink",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-06-01T09:00:00Z"));
        const { server, sent, replies, poll, started } = yield* setup(yield* database);
        yield* Effect.gen(function* () {
          yield* started;
          const { proof, payload, webPush, reminders, tasks, namedDisplays } = yield* pair;
          yield* webPush.subscribe({ payload });
          const params = { id: proof.id };
          const query = { timeZone };
          const list = reminders.list({ params, query });

          for (const title of ["Private name", "Second name"])
            yield* tasks.create({
              payload: {
                id: uuid(),
                title,
                schedule: OnceSchedule.make({}),
                partsOfDay: [],
                assignees: [],
                completion: "any",
                position: 0,
              },
            });
          yield* TestClock.adjust("35 seconds");
          yield* poll;
          assert.deepEqual(sent, []);
          yield* reminders.updateSettings({
            params,
            payload: {
              ...defaultReminderOptions,
              enabled: true,
              version: 0,
              quietHours: { start: "23:00", end: "09:02" },
            },
          });
          assert.isTrue((yield* list).quiet);
          yield* TestClock.adjust("45 seconds");
          yield* poll;
          assert.deepEqual(sent, []);
          replies.push("failed");
          yield* TestClock.adjust("1 minute");
          yield* poll;
          assert.deepEqual(sent, ["tasks"]);
          yield* TestClock.adjust("30 seconds");
          yield* poll;
          assert.lengthOf(sent, 1);
          yield* TestClock.adjust("30 seconds");
          yield* poll;
          yield* TestClock.adjust("1 minute");
          yield* poll;
          assert.deepEqual(sent, ["tasks", "tasks"]);
          const [first, second] = (yield* list).items;
          assert.isDefined(first);
          assert.isDefined(second);

          const act = (reminderId: string, action: "dismiss" | "snooze") =>
            reminders.act({
              params: { ...params, reminderId },
              query,
              payload: { action, operationId: uuid(), version: null },
            });

          yield* act(first.reminderId, "snooze");
          yield* act(second.reminderId, "dismiss");
          yield* TestClock.adjust("9 minutes");
          yield* poll;
          assert.lengthOf(sent, 2);
          yield* TestClock.adjust("2 minutes");
          yield* poll;
          assert.lengthOf(sent, 3);
          yield* namedDisplays.unlink({ payload: { linkId: proof.linkId, revision: 1 } });
          yield* tasks.create({
            payload: {
              id: uuid(),
              title: "New task",
              schedule: OnceSchedule.make({}),
              partsOfDay: [],
              assignees: [],
              completion: "any",
              position: 0,
            },
          });
          yield* TestClock.adjust("2 minutes");
          yield* poll;
          assert.lengthOf(sent, 3);
        }).pipe(Effect.provide(server));
      }),
    20000,
  );

  it.effect(
    "delivers only excepted departures while quiet and expires event retries at the start",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-06-01T09:00:00Z"));
        const { server, sent, ttls, poll, started, replies } = yield* setup(yield* database);
        yield* Effect.gen(function* () {
          yield* started;
          const { proof, payload, webPush, reminders } = yield* pair;
          const { calendars, events } = yield* client(header);
          yield* webPush.subscribe({ payload });
          const params = { id: proof.id };

          const options = {
            ...defaultReminderOptions,
            enabled: true,
            quietHours: { start: "08:00", end: "10:00" },
            quietExceptions: { event: false, departure: true, chore: false },
          };

          const { version } = yield* reminders.updateSettings({
            params,
            payload: { ...options, version: 0 },
          });

          const key = { calendarId: "home", uid: "private" };
          yield* calendars.create({
            payload: { value: calendar({ id: key.calendarId }), source: "local", ownerId: null },
          });

          const saved = yield* events.create({
            params: key,
            payload: {
              event: event({ ...key, start: utc("2026-06-01T09:00:50Z") }),
              overrides: [],
            },
          });

          yield* events.setTravel({
            params: key,
            payload: { travelMinutes: 10, version: null, eventVersion: saved.version },
          });
          yield* poll;
          assert.deepEqual(sent, ["calendar"]);
          yield* TestClock.adjust("10 seconds");
          yield* reminders.updateSettings({
            params,
            payload: { ...options, version, quietHours: null },
          });
          replies.push("failed");
          yield* poll;
          yield* TestClock.adjust("2 minutes");
          yield* poll;
          assert.deepEqual(sent, ["calendar", "calendar"]);
          assert.deepEqual(ttls, [50, 40]);
        }).pipe(Effect.provide(server));
      }),
  );
});
