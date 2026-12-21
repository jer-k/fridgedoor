import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it, layer } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import type { Change } from "@fridgedoor/domain/changes";
import { kitchenTimerMaxDurationMs } from "@fridgedoor/domain/kitchen-timers";
import {
  Clock,
  Context,
  Deferred,
  Effect,
  Fiber,
  Layer,
  Option,
  Queue,
  Result,
  Schedule,
  Stream,
} from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { SqlClient } from "effect/sql";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiLayer } from "../../src/api.ts";
import { kitchenTimersTable } from "../../src/migrations/kitchen-timers.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const isolatedDatabase = Effect.fnUntraced(function* (pg: string | undefined) {
  if (pg !== undefined) return yield* isolatedPostgresUrl(pg);

  const directory = yield* Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-kitchen-timer-test-"))),
    (path) => Effect.promise(() => rm(path, { recursive: true, force: true })),
  );

  return join(directory, "household.sqlite");
});

const scheduler = SyncScheduler.layer({
  concurrency: 2,
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

const now = Date.parse("2032-02-29T12:00:00Z");

class ServerTime extends Context.Service<
  ServerTime,
  {
    readonly set: (millis: number) => Effect.Effect<void>;
    readonly advance: (millis: number) => Effect.Effect<void>;
  }
>()("KitchenTimerTest/ServerTime") {}

const serverTimeLayer = Layer.effectContext(
  Effect.gen(function* () {
    const live = yield* Clock.Clock;
    let millis = now;

    const currentTimeMillisUnsafe = () => millis;

    const currentTimeNanosUnsafe = () => BigInt(millis) * 1_000_000n;

    const clock: Clock.Clock = {
      currentTimeMillisUnsafe,
      currentTimeMillis: Effect.sync(currentTimeMillisUnsafe),
      currentTimeNanosUnsafe,
      currentTimeNanos: Effect.sync(currentTimeNanosUnsafe),
      monotonicTimeNanosUnsafe: () => live.monotonicTimeNanosUnsafe(),
      monotonicTimeNanos: live.monotonicTimeNanos,
      sleep: (duration) => live.sleep(duration),
    };

    return Context.make(Clock.Clock, clock).pipe(
      Context.add(ServerTime, {
        set: (value) =>
          Effect.sync(() => {
            millis = value;
          }),
        advance: (value) =>
          Effect.sync(() => {
            millis += value;
          }),
      }),
    );
  }),
);

const server = (url: string) =>
  HttpRouter.serve(apiLayer(scheduler), {
    disableListenLog: true,
    disableLogger: true,
  }).pipe(
    Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive]),
    Layer.provideMerge(layerUrl(url)),
    Layer.provideMerge(NodeHttpServer.layerTest),
    Layer.provideMerge(serverTimeLayer),
  );

const pasta = { id: "pasta", name: "  Pasta 🍝  ", durationMs: 60_000 };

const bread = { id: "bread", name: "Bread", durationMs: 120_000 };

const params = { timerId: pasta.id };

const breadParams = { timerId: bread.id };

const withVersion = (version: string) => ({ params, payload: { version } });

const pg = process.env["TEST_DATABASE_URL"];

describe.each([
  { dialect: "SQLite", url: undefined },
  ...(pg === undefined ? [] : [{ dialect: "Postgres", url: pg }]),
])("Kitchen timers API on $dialect", ({ url }) => {
  it.live("aligns reconnecting clients with different wall clocks across a server restart", () =>
    Effect.gen(function* () {
      const database = yield* isolatedDatabase(url);
      const warmed = { id: "warming", name: "Warm the pan", durationMs: 5_000 };

      const first = yield* Effect.gen(function* () {
        const { kitchenTimers } = yield* HttpApiClient.make(FridgedoorApi);
        const { timer } = yield* kitchenTimers.start({ payload: pasta });
        const running = yield* kitchenTimers.start({ payload: bread });
        const paused = yield* kitchenTimers.pause(withVersion(timer.version));
        const expiring = yield* kitchenTimers.start({ payload: warmed });

        assert.equal(paused.timer.remainingMs, pasta.durationMs);
        assert.equal(running.timer.deadlineMs, now + bread.durationMs);

        return { paused: paused.timer, running: running.timer, expiring: expiring.timer };
      }).pipe(Effect.provide(server(database)));

      yield* Effect.gen(function* () {
        const time = yield* ServerTime;
        const elapsed = 11_500;

        yield* time.set(now + elapsed);

        const clientA = yield* HttpApiClient.make(FridgedoorApi);
        const early = yield* clientA.kitchenTimers.get({ params: breadParams });

        assert.equal(early.serverNowMs, now + elapsed);
        assert.equal(early.timer.version, first.running.version);

        const later = 21_250;

        yield* time.advance(later);

        const clientB = yield* HttpApiClient.make(FridgedoorApi);
        const reconnected = yield* clientB.kitchenTimers.list();
        const running = reconnected.timers.find(({ id }) => id === bread.id);

        assert.isDefined(running);
        assert.deepEqual(
          reconnected.timers.find(({ id }) => id === pasta.id),
          first.paused,
        );
        assert.deepEqual(
          reconnected.timers.find(({ id }) => id === warmed.id),
          {
            ...first.expiring,
            state: "expired",
            remainingMs: 0,
          },
        );
        assert.equal(reconnected.serverNowMs, now + elapsed + later);
        assert.equal(running.deadlineMs, early.timer.deadlineMs);
        assert.isNotNull(running.deadlineMs);
        assert.isNotNull(early.timer.deadlineMs);

        const clientAWallTime = reconnected.serverNowMs - 900_000;
        const clientBWallTime = reconnected.serverNowMs + 300_000;
        const clientAMonotonicAnchor = 12_345;
        const clientAMonotonicNow = clientAMonotonicAnchor + later;

        const projectedA =
          early.timer.deadlineMs -
          early.serverNowMs -
          (clientAMonotonicNow - clientAMonotonicAnchor);

        const projectedB = running.deadlineMs - reconnected.serverNowMs;

        assert.notEqual(running.deadlineMs - clientAWallTime, running.deadlineMs - clientBWallTime);
        assert.equal(projectedA, projectedB);
        assert.equal(projectedB, running.remainingMs);
        assert.equal(projectedB, bread.durationMs - elapsed - later);

        const atDeadline = running.deadlineMs;

        yield* time.set(atDeadline);

        const [a, b] = yield* Effect.all([
          clientA.kitchenTimers.get({ params: breadParams }),
          clientB.kitchenTimers.get({ params: breadParams }),
        ]);

        assert.deepEqual(a, b);
        assert.equal(a.timer.state, "expired");
        assert.equal(a.timer.remainingMs, 0);
        assert.equal(a.timer.version, first.running.version);
      }).pipe(Effect.provide(server(database)));
    }),
  );

  it.live("keeps removals and their exact retry outcomes after restarting", () =>
    Effect.gen(function* () {
      const database = yield* isolatedDatabase(url);

      const removals = yield* Effect.gen(function* () {
        const time = yield* ServerTime;
        const { kitchenTimers } = yield* HttpApiClient.make(FridgedoorApi);
        const { timer: cancelled } = yield* kitchenTimers.start({ payload: bread });
        const { timer: expiring } = yield* kitchenTimers.start({ payload: pasta });
        const cancel = { params: breadParams, payload: { version: cancelled.version } };
        const dismiss = withVersion(expiring.version);

        yield* kitchenTimers.cancel(cancel);
        yield* time.advance(pasta.durationMs);
        yield* kitchenTimers.dismiss(dismiss);

        return { cancel, dismiss };
      }).pipe(Effect.provide(server(database)));

      yield* Effect.gen(function* () {
        const time = yield* ServerTime;

        yield* time.set(now + bread.durationMs);

        const { kitchenTimers } = yield* HttpApiClient.make(FridgedoorApi);

        assert.deepEqual(yield* kitchenTimers.list(), {
          serverNowMs: now + bread.durationMs,
          timers: [],
        });
        assert.equal(
          (yield* kitchenTimers.cancel({ ...removals.cancel, responseMode: "response-only" }))
            .status,
          204,
        );
        assert.equal(
          (yield* kitchenTimers.dismiss({ ...removals.dismiss, responseMode: "response-only" }))
            .status,
          204,
        );

        for (const payload of [pasta, bread]) {
          const missing = { params: { timerId: payload.id } };

          assert.deepEqual(
            yield* kitchenTimers.get(missing).pipe(Effect.flip),
            new NotFound({ id: payload.id }),
          );
          assert.deepEqual(
            yield* kitchenTimers.start({ payload }).pipe(Effect.flip),
            new Conflict({ id: payload.id }),
          );
        }

        assert.instanceOf(
          yield* kitchenTimers.cancel(removals.dismiss).pipe(Effect.flip),
          Conflict,
        );
        assert.instanceOf(
          yield* kitchenTimers.dismiss(removals.cancel).pipe(Effect.flip),
          Conflict,
        );
      }).pipe(Effect.provide(server(database)));
    }),
  );

  const testServer = Layer.unwrap(Effect.map(isolatedDatabase(url), server));

  layer(testServer, { buildPerTest: true, excludeTestServices: true })((it) => {
    if (url !== undefined) {
      it.effect("checks expiry after an HTTP action has waited on the Postgres row lock", () =>
        Effect.gen(function* () {
          const { kitchenTimers } = yield* HttpApiClient.make(FridgedoorApi);
          const sql = yield* SqlClient.SqlClient;
          const time = yield* ServerTime;
          const { timer } = yield* kitchenTimers.start({ payload: pasta });
          const acquired = yield* Deferred.make<void>();
          const release = yield* Deferred.make<void>();

          const holder = yield* sql
            .withTransaction(
              Effect.gen(function* () {
                yield* sql`SELECT id FROM ${sql(kitchenTimersTable)} WHERE id = ${pasta.id} FOR UPDATE`;
                yield* Deferred.succeed(acquired, undefined);
                yield* Deferred.await(release);
              }),
            )
            .pipe(Effect.forkScoped);

          yield* Deferred.await(acquired);
          yield* time.advance(pasta.durationMs - 1);

          const pause = yield* kitchenTimers
            .pause(withVersion(timer.version))
            .pipe(Effect.result, Effect.forkScoped);

          yield* sql<{ waiting: boolean }>`
            SELECT EXISTS (
              SELECT 1 FROM pg_stat_activity WHERE datname = current_database()
                AND wait_event_type = 'Lock' AND query LIKE ${`%"${kitchenTimersTable}"%FOR UPDATE%`}
            ) AS waiting
          `.pipe(
            Effect.repeat({
              schedule: Schedule.spaced("5 millis"),
              until: ([row]) => row?.waiting === true,
            }),
            Effect.timeout("2 seconds"),
          );

          yield* time.advance(1);
          yield* Deferred.succeed(release, undefined);
          yield* Fiber.join(holder);

          const result = yield* Fiber.join(pause);
          assert.deepEqual(result, Result.fail(new Conflict({ id: timer.id })));
          assert.equal((yield* kitchenTimers.get({ params })).timer.state, "expired");
        }),
      );
    }

    it.effect("lists mixed-case timer IDs in the same order across database collations", () =>
      Effect.gen(function* () {
        const { kitchenTimers } = yield* HttpApiClient.make(FridgedoorApi);

        for (const id of ["tea", "Tea", "Z", "a", "Tea_2", "Tea-1", "2"]) {
          yield* kitchenTimers.start({ payload: { ...pasta, id } });
        }

        const { timers } = yield* kitchenTimers.list();
        assert.deepEqual(
          timers.map(({ id }) => id),
          ["2", "Tea", "Tea-1", "Tea_2", "Z", "a", "tea"],
        );
      }),
    );

    it.effect("validates wire payloads and serves uncached clock samples even with no timers", () =>
      Effect.gen(function* () {
        const http = yield* HttpClient.HttpClient;
        const { kitchenTimers } = yield* HttpApiClient.make(FridgedoorApi);
        const path = "/api/kitchen-timers";
        const start = HttpClientRequest.post(path);

        const [empty, response] = yield* kitchenTimers.list({
          responseMode: "decoded-and-response",
        });

        assert.deepEqual(empty, { serverNowMs: now, timers: [] });
        assert.equal(response.headers["cache-control"], "no-store");

        for (const change of [
          { id: "" },
          { id: "bad/id" },
          { name: "  " },
          { name: "Pasta\nprep" },
          { name: "Pasta\0 prep" },
          { name: "\uD800" },
          { name: "x".repeat(121) },
          { durationMs: 0 },
          { durationMs: -1 },
          { durationMs: 1.25 },
          { durationMs: kitchenTimerMaxDurationMs + 1 },
          { durationMs: "60000" },
          { durationMs: undefined },
        ]) {
          const request = start.pipe(HttpClientRequest.bodyJsonUnsafe({ ...pasta, ...change }));

          assert.equal((yield* http.execute(request)).status, 400);
        }

        const invalidVersion = HttpClientRequest.post(`${path}/pasta/pause`).pipe(
          HttpClientRequest.bodyJsonUnsafe({ version: "bogus" }),
        );

        const missing = yield* http.get(`${path}/pasta`);

        assert.equal((yield* http.execute(invalidVersion)).status, 400);
        assert.equal((yield* http.get(`${path}/invalid%20id`)).status, 400);
        assert.equal(missing.status, 404);
        assert.equal(missing.headers["cache-control"], "no-store");
        assert.deepEqual(
          yield* kitchenTimers.get({ params }).pipe(Effect.flip),
          new NotFound({ id: pasta.id }),
        );
        assert.instanceOf(
          yield* kitchenTimers
            .pause(withVersion("12fb4dec-d283-434b-9952-eed4580d426e"))
            .pipe(Effect.flip),
          NotFound,
        );
        assert.deepEqual(yield* kitchenTimers.list(), empty);
      }),
    );

    it.effect(
      "retries a lost start reply and keeps exact retry outcomes through pause, resume and expiry",
      () =>
        Effect.gen(function* () {
          const time = yield* ServerTime;
          const http = yield* HttpClient.HttpClient;
          const { kitchenTimers } = yield* HttpApiClient.make(FridgedoorApi);
          const start = { payload: pasta };

          const post = HttpClientRequest.post("/api/kitchen-timers").pipe(
            HttpClientRequest.bodyJsonUnsafe(pasta),
          );

          assert.equal((yield* http.execute(post)).status, 201);

          yield* time.advance(5_000);

          const retried = yield* kitchenTimers.start(start);

          assert.deepInclude(retried.timer, {
            ...pasta,
            deadlineMs: now + pasta.durationMs,
            remainingMs: 55_000,
            state: "running",
          });
          assert.deepEqual((yield* kitchenTimers.list()).timers, [retried.timer]);
          assert.instanceOf(
            yield* kitchenTimers
              .start({ payload: { ...pasta, durationMs: 50_000 } })
              .pipe(Effect.flip),
            Conflict,
          );

          const pause = withVersion(retried.timer.version);
          const paused = yield* kitchenTimers.pause(pause);

          yield* time.advance(120_000);

          assert.deepEqual((yield* kitchenTimers.pause(pause)).timer, paused.timer);
          assert.deepEqual((yield* kitchenTimers.start(start)).timer, paused.timer);
          assert.deepInclude(paused.timer, {
            state: "paused",
            deadlineMs: null,
            remainingMs: 55_000,
          });

          const resume = withVersion(paused.timer.version);
          const resumed = yield* kitchenTimers.resume(resume);

          assert.deepInclude(resumed.timer, {
            state: "running",
            deadlineMs: now + 180_000,
            remainingMs: 55_000,
          });
          assert.instanceOf(yield* kitchenTimers.pause(pause).pipe(Effect.flip), Conflict);

          yield* time.set(now + 180_000);

          const expired = yield* kitchenTimers.resume(resume);

          assert.deepInclude(expired.timer, {
            state: "expired",
            deadlineMs: now + 180_000,
            version: resumed.timer.version,
            remainingMs: 0,
          });
          assert.deepEqual(yield* kitchenTimers.start(start), expired);
        }),
    );

    it.effect(
      "accepts one competing action before expiry and permits only dismissal at the deadline",
      () =>
        Effect.gen(function* () {
          const time = yield* ServerTime;
          const { kitchenTimers } = yield* HttpApiClient.make(FridgedoorApi);
          const start = kitchenTimers.start({ payload: pasta });
          const [first, same] = yield* Effect.all([start, start], { concurrency: "unbounded" });

          const other = yield* kitchenTimers.start({
            payload: { ...bread, durationMs: pasta.durationMs },
          });

          const action = withVersion(first.timer.version);

          assert.deepEqual(first, same);
          assert.instanceOf(yield* kitchenTimers.resume(action).pipe(Effect.flip), Conflict);
          assert.instanceOf(yield* kitchenTimers.dismiss(action).pipe(Effect.flip), Conflict);

          yield* time.advance(pasta.durationMs - 1);

          const [pause, cancel] = yield* Effect.all(
            [
              kitchenTimers.pause(action).pipe(Effect.result),
              kitchenTimers.cancel(action).pipe(Effect.result),
            ],
            { concurrency: "unbounded" },
          );

          assert.notEqual(Result.isSuccess(pause), Result.isSuccess(cancel));

          if (Result.isSuccess(pause)) {
            assert.equal(pause.success.timer.remainingMs, 1);
            assert.deepEqual(yield* kitchenTimers.get({ params }), pause.success);
          }

          yield* time.advance(1);

          const atExpiry = { params: breadParams, payload: { version: other.timer.version } };
          const expired = yield* kitchenTimers.get({ params: breadParams });

          assert.deepInclude(expired.timer, {
            state: "expired",
            remainingMs: 0,
            version: other.timer.version,
          });

          const [latePause, lateCancel, dismiss, repeat] = yield* Effect.all(
            [
              kitchenTimers.pause(atExpiry).pipe(Effect.flip),
              kitchenTimers.cancel(atExpiry).pipe(Effect.flip),
              kitchenTimers.dismiss({ ...atExpiry, responseMode: "response-only" }),
              kitchenTimers.dismiss({ ...atExpiry, responseMode: "response-only" }),
            ],
            { concurrency: "unbounded" },
          );

          assert.instanceOf(latePause, Conflict);
          assert.instanceOf(lateCancel, Conflict);
          assert.equal(dismiss.status, 204);
          assert.equal(repeat.status, 204);
          assert.instanceOf(
            yield* kitchenTimers.get({ params: breadParams }).pipe(Effect.flip),
            NotFound,
          );
        }),
    );

    it.effect(
      "signals only committed changes, leaving clock ticks, expiry and retries silent",
      () =>
        Effect.gen(function* () {
          const time = yield* ServerTime;
          const { kitchenTimers, changes: feed } = yield* HttpApiClient.make(FridgedoorApi);
          const stream = yield* feed.stream();
          const changes = yield* Queue.unbounded<typeof Change.Type>();
          const next = Queue.take(changes).pipe(Effect.timeout("2 seconds"));

          const quiet = Queue.take(changes).pipe(Effect.timeoutOption("100 millis"));

          yield* Stream.runForEach(stream, (change) => Queue.offer(changes, change)).pipe(
            Effect.forkScoped,
          );

          assert.equal(yield* next, "ready");

          const start = { payload: { ...pasta, durationMs: 3_000 } };
          const started = yield* kitchenTimers.start(start);

          assert.equal(yield* next, "changed");
          assert.deepEqual(yield* kitchenTimers.get({ params }), started);
          assert.deepEqual(yield* kitchenTimers.start(start), started);

          const pause = withVersion(started.timer.version);
          const paused = yield* kitchenTimers.pause(pause);
          assert.equal(yield* next, "changed");
          assert.deepEqual(yield* kitchenTimers.pause(pause), paused);

          const resume = withVersion(paused.timer.version);
          const resumed = yield* kitchenTimers.resume(resume);
          assert.equal(yield* next, "changed");

          for (const state of ["running", "running", "expired"]) {
            yield* time.advance(1_000);

            assert.equal((yield* kitchenTimers.get({ params })).timer.state, state);
            assert.isTrue(Option.isNone(yield* quiet));
          }

          const dismiss = withVersion(resumed.timer.version);

          assert.instanceOf(yield* kitchenTimers.cancel(dismiss).pipe(Effect.flip), Conflict);
          assert.isTrue(Option.isNone(yield* quiet));

          yield* kitchenTimers.dismiss(dismiss);

          assert.equal(yield* next, "changed");
          assert.deepEqual((yield* kitchenTimers.list()).timers, []);

          yield* kitchenTimers.dismiss(dismiss);

          assert.isTrue(Option.isNone(yield* quiet));
        }),
    );
  });
});
