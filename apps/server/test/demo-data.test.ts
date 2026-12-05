import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { OnceSchedule } from "@fridgedoor/domain/tasks";
import { ConfigProvider, Effect, Layer } from "effect";
import { FetchHttpClient, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiLayer } from "../src/api.ts";
import { DemoInitialization, initializeDemoData } from "../src/demo-data.ts";
import { Household } from "../src/household.ts";
import { demoInitializationTable } from "../src/migrations/index.ts";
import { TaskStore } from "../src/tasks/store.ts";
import { layerUrl } from "../src/node/database.ts";
import { IcsFeedPolicyLive } from "../src/node/ics-feed-network.ts";
import { NodeSyncScheduler } from "../src/node/sync-driver.ts";
import { isolatedPostgresUrl } from "./isolated-postgres.ts";

const pgUrl = process.env["TEST_DATABASE_URL"];

const isolatedDatabase = (pg: string | undefined) =>
  Effect.gen(function* () {
    if (pg === undefined) {
      const directory = yield* Effect.acquireRelease(
        Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-demo-test-"))),
        (path) => Effect.promise(() => rm(path, { recursive: true, force: true })),
      );

      return join(directory, "household.sqlite");
    }

    return yield* isolatedPostgresUrl(pg);
  });

const server = (url: string, demo?: "true" | "false") => {
  const initialization = demo === undefined ? Layer.empty : DemoInitialization;

  return HttpRouter.serve(apiLayer(NodeSyncScheduler), {
    disableListenLog: true,
    disableLogger: true,
  }).pipe(
    Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive]),
    Layer.provide(initialization.pipe(Layer.provideMerge(layerUrl(url)))),
    Layer.provide(
      ConfigProvider.layer(
        ConfigProvider.fromUnknown({
          FRIDGEDOOR_DEMO_DATA: demo,
          FRIDGEDOOR_DEMO_TIME_ZONE: "America/Los_Angeles",
        }),
      ),
    ),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );
};

const now = Date.parse("2026-12-04T03:00:00Z");

const today = {
  timeZone: "America/Los_Angeles",
  from: "2026-12-03T08:00:00Z",
  to: "2026-12-04T08:00:00Z",
};

const readHousehold = Effect.gen(function* () {
  const client = yield* HttpApiClient.make(FridgedoorApi);

  return {
    members: yield* client.members.list(),
    tasks: yield* client.tasks.list(),
    views: yield* client.taskViews.list(),
    occurrences: yield* client.tasks.occurrences({ query: today }),
  };
});

describe.each(
  pgUrl === undefined
    ? ([["sqlite", undefined]] as const)
    : ([
        ["sqlite", undefined],
        ["pg", pgUrl],
      ] as const),
)("%s demo data", (_, pg) => {
  it.effect("seeds once, reads today's occurrences, and never restores removed seed data", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);
      yield* TestClock.setTime(now);
      const seeded = yield* readHousehold.pipe(Effect.provide(server(url, "true")));

      assert.deepEqual(
        seeded.members.map(({ name }) => name),
        ["Jules", "Kit", "Robin"],
      );
      assert.deepEqual(
        seeded.views.map(({ name }) => name),
        ["By person", "By time of day"],
      );
      assert.lengthOf(seeded.tasks, 6);
      assert.lengthOf(seeded.occurrences, 6);
      assert.strictEqual(
        seeded.occurrences.every(({ day }) => day === "2026-12-03"),
        true,
      );
      assert.lengthOf(
        seeded.occurrences.flatMap(({ slots }) => slots.filter(({ status }) => status === "done")),
        2,
      );
      assert.deepEqual(yield* readHousehold.pipe(Effect.provide(server(url, "true"))), seeded);

      yield* Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);

        for (const { id, version } of seeded.members) {
          yield* client.members.remove({ params: { memberId: id }, query: { version } });
        }

        for (const { id, version } of seeded.tasks) {
          yield* client.tasks.remove({ params: { taskId: id }, query: { version } });
        }
      }).pipe(Effect.provide(server(url, "true")));

      const cleared = yield* readHousehold.pipe(Effect.provide(server(url, "true")));
      assert.deepEqual(cleared.members, []);
      assert.deepEqual(cleared.tasks, []);
    }),
  );

  it.effect("rolls back the first member and the initialization marker before retrying", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);
      yield* TestClock.setTime(now);
      const failure = new Error("Interrupted demo write");

      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const household = yield* Household;
        const markers = sql`SELECT id FROM ${sql(demoInitializationTable)}`;

        const result = yield* initializeDemoData.pipe(
          Effect.provideService(Household, {
            ...household,
            createMember: (id, details) =>
              id === "demo-robin"
                ? household.createMember(id, details)
                : Effect.gen(function* () {
                    assert.deepEqual(
                      (yield* household.listMembers()).map(({ id }) => id),
                      ["demo-robin"],
                    );
                    assert.deepEqual(yield* markers, [{ id: 1 }]);

                    return yield* Effect.die(failure);
                  }),
          }),
          Effect.catchDefect((defect) => Effect.succeed(defect)),
        );

        assert.strictEqual(result, failure);
        assert.deepEqual(yield* household.listMembers(), []);
        assert.deepEqual(yield* markers, []);
        yield* initializeDemoData;
        assert.lengthOf(yield* household.listMembers(), 3);
        assert.deepEqual(yield* markers, [{ id: 1 }]);
      }).pipe(
        Effect.provide(
          Layer.merge(
            Layer.merge(Household.layer, TaskStore.layer).pipe(Layer.provideMerge(layerUrl(url))),
            ConfigProvider.layer(ConfigProvider.fromUnknown({ FRIDGEDOOR_DEMO_DATA: "true" })),
          ),
        ),
      );
    }),
  );

  it.effect.each(["members", "tasks"] as const)(
    "preserves existing %s and records the decision",
    (kind) =>
      Effect.gen(function* () {
        const url = yield* isolatedDatabase(pg);
        yield* TestClock.setTime(now);

        yield* Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);

          if (kind === "members") {
            yield* client.members.create({
              payload: { id: "existing", name: "Leslie", colour: "navy" },
            });
          } else {
            yield* client.tasks.create({
              payload: {
                id: "existing",
                title: "Bring in the mail",
                position: 0,
                completion: "any",
                assignees: [],
                partsOfDay: [],
                schedule: OnceSchedule.make({}),
              },
            });
          }
        }).pipe(Effect.provide(server(url)));

        const original = yield* readHousehold.pipe(Effect.provide(server(url)));
        assert.deepEqual(yield* readHousehold.pipe(Effect.provide(server(url, "true"))), original);
      }),
  );

  it.effect("keeps a database initialized with seeding disabled empty on a later startup", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);
      const empty = yield* readHousehold.pipe(Effect.provide(server(url, "false")));
      assert.deepEqual(empty.members, []);
      assert.deepEqual(yield* readHousehold.pipe(Effect.provide(server(url, "true"))), empty);
    }),
  );
});
