import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import type { Change } from "@fridgedoor/domain/changes";
import type { HouseholdTimeZone } from "@fridgedoor/domain/household-time-zone";
import { Conflict } from "@fridgedoor/domain/shared";
import { AfterCompletionSchedule } from "@fridgedoor/domain/tasks";
import { Effect, Layer, Option, Queue, Result, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { Migrator, SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiLayer } from "../../src/api.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import {
  dinnersTable,
  migrations,
  taskCompletionsTable,
  tasksTable,
} from "../../src/migrations/index.ts";
import { clientLayer, layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const scheduler = SyncScheduler.layer({
  concurrency: 2,
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

const server = (url: string) =>
  HttpRouter.serve(apiLayer(scheduler), { disableListenLog: true, disableLogger: true }).pipe(
    Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive]),
    Layer.provideMerge(layerUrl(url)),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );

const sqliteFile = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-time-zone-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
).pipe(Effect.map((dir) => join(dir, "household.sqlite")));

const pg = process.env["TEST_DATABASE_URL"];

const client = HttpApiClient.make(FridgedoorApi);

const initial = { timeZone: null, version: 0 };

const first = { timeZone: "America/Los_Angeles", version: 0 };

const path = "/api/household/time-zone";

const migrate27 = Migrator.make({})({
  loader: Migrator.fromRecord(
    Object.fromEntries(
      Object.entries(migrations).filter(([name]) => Number.parseInt(name, 10) <= 27),
    ),
  ),
  table: "fridgedoor_migrations",
});

const history = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const tasks = yield* sql`SELECT * FROM ${sql(tasksTable)}`;
  const completions = yield* sql`SELECT * FROM ${sql(taskCompletionsTable)}`;
  const dinners = yield* sql`SELECT * FROM ${sql(dinnersTable)}`;

  return { tasks, completions, dinners };
});

describe.each([
  { dialect: "SQLite", database: sqliteFile },
  ...(pg === undefined ? [] : [{ dialect: "Postgres", database: isolatedPostgresUrl(pg) }]),
])("Household time zone HTTP on $dialect", ({ database }) => {
  it.effect(
    "serves the initial setting and validates named zones and revisions without caching",
    () =>
      Effect.gen(function* () {
        const url = yield* database;

        yield* Effect.gen(function* () {
          const http = yield* HttpClient.HttpClient;
          const get = yield* http.get(path);
          assert.equal(get.status, 200);
          assert.equal(get.headers["cache-control"], "no-store");
          assert.deepEqual(yield* get.json, initial);

          const write = (payload: Partial<HouseholdTimeZone>) =>
            http.execute(
              HttpClientRequest.put(path).pipe(HttpClientRequest.bodyJsonUnsafe(payload)),
            );

          for (const invalid of [
            { version: 0 },
            { ...first, timeZone: "+05:00" },
            { ...first, timeZone: "Mars/Olympus" },
            { ...first, timeZone: " UTC " },
            { ...first, version: -1 },
            { ...first, version: 1.5 },
            { ...first, version: 2_147_483_648 },
          ]) {
            const rejected = yield* write(invalid);
            assert.equal(rejected.status, 400);
            assert.equal(rejected.headers["cache-control"], "no-store");
          }

          const saved = yield* write(first);
          assert.equal(saved.status, 200);
          assert.equal(saved.headers["cache-control"], "no-store");
          assert.deepEqual(yield* saved.json, { ...first, version: 1 });

          const conflicted = yield* write({ timeZone: null, version: 0 });
          assert.equal(conflicted.status, 409);
          assert.equal(conflicted.headers["cache-control"], "no-store");
        }).pipe(Effect.provide(server(url)));
      }),
  );

  it.effect("serializes competing writes and signals only actual committed changes", () =>
    Effect.gen(function* () {
      const url = yield* database;

      yield* Effect.gen(function* () {
        const { householdTimeZone, changes, displays } = yield* client;
        const write = (payload: HouseholdTimeZone) => householdTimeZone.update({ payload });

        const stream = yield* changes.stream();
        const signals = yield* Queue.unbounded<typeof Change.Type>();
        const next = Queue.take(signals);
        yield* Stream.runForEach(stream, (signal) => Queue.offer(signals, signal)).pipe(
          Effect.forkScoped,
        );
        assert.equal(yield* next, "ready");
        assert.deepEqual(yield* write(initial), initial);

        const display = yield* displays.getAppearance({
          params: { id: SecureRandom.uuidV4Unsafe() },
        });

        const writes = [first, { timeZone: "Asia/Tokyo", version: 0 }];

        const results = yield* Effect.all(
          writes.map((payload) => write(payload).pipe(Effect.result)),
          {
            concurrency: 2,
          },
        );

        const [won] = results.filter(Result.isSuccess);
        const [lost] = results.filter(Result.isFailure);
        assert.isDefined(won);
        assert.instanceOf(lost?.failure, Conflict);
        assert.equal(won.success.version, 1);
        assert.equal(yield* next, "changed");
        assert.deepEqual(yield* householdTimeZone.get(), won.success);
        assert.deepEqual(yield* write({ ...won.success, version: 0 }), won.success);
        assert.deepEqual(yield* write(won.success), won.success);
        assert.isTrue(
          Option.isNone(yield* TestClock.withLive(next.pipe(Effect.timeoutOption("150 millis")))),
        );

        const reset = { timeZone: null, version: 1 };
        const cleared = { timeZone: null, version: 2 };
        assert.deepEqual(yield* write(reset), cleared);
        assert.equal(yield* next, "changed");
        assert.deepEqual(yield* write(reset), cleared);
        assert.deepEqual(yield* householdTimeZone.get(), cleared);
        assert.instanceOf(yield* write(initial).pipe(Effect.flip), Conflict);
        assert.deepEqual(yield* displays.getAppearance({ params: { id: display.id } }), display);
      }).pipe(Effect.scoped, Effect.provide(server(url)));
    }),
  );

  it.effect(
    "upgrades migration 27, preserves dates and completion history, and replays after restart",
    () =>
      Effect.gen(function* () {
        const url = yield* database;

        const before = yield* Effect.gen(function* () {
          yield* migrate27;
          const sql = yield* SqlClient.SqlClient;

          const task = JSON.stringify({
            title: "Water plants",
            partsOfDay: [],
            schedule: AfterCompletionSchedule.make({ start: "2026-12-01", everyDays: 2 }),
            completion: "any",
            position: 0,
          });

          yield* sql`INSERT INTO ${sql(tasksTable)} (id, data, version) VALUES ('plants', ${task}, 'task-1')`;
          yield* sql`INSERT INTO ${sql(taskCompletionsTable)}
          (task_id, occurrence_key, part_of_day, slot, status, at, at_ms, local_day, cycle_finished)
          VALUES ('plants', '2026-12-01', '', '', 'done', '2026-12-02T02:00:00Z',
            1796176800000, '2026-12-01', 1)`;
          yield* sql`INSERT INTO ${sql(dinnersTable)} (date, text, version)
          VALUES ('2026-12-01', 'Soup', 'dinner-1')`;

          const snapshot = yield* history;

          return {
            ...snapshot,
            tasks: snapshot.tasks.map((row) => ({
              ...row,
              incarnation: "existing:plants",
              reminder_created_at: null,
            })),
          };
        }).pipe(Effect.provide(clientLayer(url)));

        yield* Effect.gen(function* () {
          const { householdTimeZone } = yield* client;
          assert.deepEqual(yield* householdTimeZone.get(), initial);
          assert.deepEqual(yield* history, before);
          assert.deepEqual(yield* householdTimeZone.update({ payload: first }), {
            ...first,
            version: 1,
          });
        }).pipe(Effect.provide(server(url)));

        yield* Effect.gen(function* () {
          const { householdTimeZone, tasks } = yield* client;
          assert.equal((yield* tasks.get({ params: { taskId: "plants" } })).version, "task-1");
          assert.deepEqual(yield* householdTimeZone.get(), { ...first, version: 1 });
          assert.deepEqual(yield* householdTimeZone.update({ payload: first }), {
            ...first,
            version: 1,
          });
          assert.deepEqual(yield* history, before);
        }).pipe(Effect.provide(server(url)));
      }),
  );
});
