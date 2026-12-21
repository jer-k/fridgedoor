import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { InvalidWeekGroceries, WeekGroceriesChanged } from "@fridgedoor/domain/dinners";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import { Effect, Fiber, Layer, Result, Schedule, Stream } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { Migrator, SqlClient } from "effect/sql";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiLayer } from "../../src/api.ts";
import { HouseholdChanges } from "../../src/changes/household-changes.ts";
import { DinnerStore } from "../../src/dinners/store.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { ListStore } from "../../src/lists/store.ts";
import { migrations } from "../../src/migrations/index.ts";
import { clientLayer, layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const idleScheduler = SyncScheduler.layer({
  concurrency: 2,
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

const server = (url: string) =>
  HttpRouter.serve(apiLayer(idleScheduler), { disableListenLog: true, disableLogger: true }).pipe(
    Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive, layerUrl(url)]),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );

const sqliteFile = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-week-groceries-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
).pipe(Effect.map((dir) => join(dir, "test.sqlite")));

const pg = process.env["TEST_DATABASE_URL"];

const start = "2032-01-01";

const listId = "shop";

const params = { listId };

const meal = {
  id: "soup",
  name: "Soup",
  ingredients: ["Salt", "2 eggs", "2 eggs", "2 eggs", "2 limes", "salt", " Rice", "Rice"],
};

const reviewRequest = { start, listId, pantryExcludedIds: [] };

const lineId = (date: string, version: string, line: number) => `${date}-${version}-${line}`;

const mealDinner = { kind: "meal", mealId: meal.id } as const;

const client = HttpApiClient.make(FridgedoorApi);

const migratePrevious = Migrator.make({})({
  loader: Migrator.fromRecord(
    Object.fromEntries(
      Object.entries(migrations).filter(([name]) => Number.parseInt(name, 10) < 27),
    ),
  ),
  table: "fridgedoor_migrations",
});

describe.each([
  { dialect: "SQLite", database: sqliteFile },
  ...(pg === undefined ? [] : [{ dialect: "Postgres", database: isolatedPostgresUrl(pg) }]),
])("Weekly groceries HTTP on $dialect", ({ database }) => {
  it.effect("upgrades existing dinners, recipes and lists before reviewing them", () =>
    Effect.gen(function* () {
      const url = yield* database;

      const previous = Layer.mergeAll(DinnerStore.layer, ListStore.layer).pipe(
        Layer.provide(
          Layer.succeed(HouseholdChanges, { notify: Effect.void, changes: Stream.empty }),
        ),
        Layer.provideMerge(clientLayer(url)),
      );

      yield* Effect.gen(function* () {
        yield* migratePrevious;
        const dinners = yield* DinnerStore;
        const lists = yield* ListStore;
        yield* dinners.createMeal(meal.id, meal);
        yield* dinners.setDinner(start, { version: null, dinner: mealDinner });
        yield* lists.create(listId, "Groceries");
        yield* lists.addItem(listId, { id: "salt", text: "Salt" });
      }).pipe(Effect.provide(previous));

      yield* Effect.gen(function* () {
        const { dinners } = yield* client;
        const reviewed = yield* dinners.reviewWeekGroceries({ payload: reviewRequest });
        assert.equal(reviewed.days[0]?.dinner?.kind, "meal");
        assert.equal(reviewed.ingredients[0]?.activeMatchCount, 1);

        const eggs = reviewed.ingredients
          .filter(({ text }) => text === "2 eggs")
          .flatMap(({ sources }) => sources.map(({ id }) => id))
          .slice(0, 1);

        const receipt = yield* dinners.commitWeekGroceries({
          payload: {
            ...reviewRequest,
            requestId: "upgrade",
            selectedIds: eggs,
            reviewVersion: reviewed.reviewVersion,
          },
        });

        assert.deepEqual(
          receipt.added.map(({ ingredientId }) => ingredientId),
          eggs,
        );
      }).pipe(Effect.provide(server(url)));
    }),
  );

  it.effect(
    "reviews every occurrence and replays after plan changes, list deletion and restart",
    () =>
      Effect.gen(function* () {
        const url = yield* database;

        const { payload, receipt } = yield* Effect.gen(function* () {
          const { dinners, meals, lists } = yield* client;
          const soup = yield* meals.create({ payload: meal });
          const firstEggs = lineId(start, soup.version, 2);
          const secondEggs = lineId(start, soup.version, 3);
          const pantryEggs = lineId(start, soup.version, 4);
          const rice = lineId(start, soup.version, 8);
          const unknown = lineId(start, soup.version, 99);
          yield* meals.create({ payload: { id: "toast", name: "Toast" } });

          const first = yield* dinners.set({
            params: { date: start },
            payload: { version: null, dinner: mealDinner },
          });

          yield* dinners.set({
            params: { date: "2032-01-03" },
            payload: { version: null, dinner: { kind: "text", text: "Leftovers" } },
          });
          yield* dinners.set({
            params: { date: "2032-01-05" },
            payload: { version: null, dinner: { kind: "meal", mealId: "toast" } },
          });
          yield* dinners.set({
            params: { date: "2032-01-06" },
            payload: { version: null, dinner: mealDinner },
          });
          const destination = yield* lists.create({ payload: { id: listId, name: "Groceries" } });
          yield* lists.create({ payload: { id: "other", name: "Market" } });
          yield* lists.addItem({ params, payload: { id: "salt", text: "Salt" } });
          yield* lists.addItem({ params, payload: { id: "extra-salt", text: "Salt" } });

          const oldRice = yield* lists.addItem({
            params,
            payload: { id: "old-rice", text: "Rice" },
          });

          yield* lists.updateItem({
            params: { ...params, itemId: oldRice.id },
            payload: { ...oldRice, checked: true },
          });

          const preview = yield* dinners.reviewWeekGroceries({ payload: reviewRequest });
          assert.deepEqual(
            yield* Effect.flip(
              dinners.reviewWeekGroceries({ payload: { ...reviewRequest, start: "9999-12-26" } }),
            ),
            new InvalidWeekGroceries({ reason: "week" }),
          );
          assert.deepEqual(
            yield* Effect.flip(
              dinners.reviewWeekGroceries({
                payload: { ...reviewRequest, pantryExcludedIds: [unknown] },
              }),
            ),
            new InvalidWeekGroceries({ reason: "pantry" }),
          );
          assert.deepEqual(preview.destination, destination);
          assert.deepEqual(
            preview.days.map(({ date, dinner }) => [date, dinner?.kind ?? null]),
            [
              [start, "meal"],
              ["2032-01-02", null],
              ["2032-01-03", "text"],
              ["2032-01-04", null],
              ["2032-01-05", "meal"],
              ["2032-01-06", "meal"],
              ["2032-01-07", null],
            ],
          );
          assert.deepEqual(preview.days[4]?.dinner, {
            kind: "meal",
            mealId: "toast",
            name: "Toast",
            version: (yield* meals.get({ params: { mealId: "toast" } })).version,
            ingredientCount: 0,
          });
          assert.deepEqual(
            preview.ingredients.map(({ text, count, activeMatchCount }) => [
              text,
              count,
              activeMatchCount,
            ]),
            [
              ["Salt", 2, 2],
              ["2 eggs", 6, 0],
              ["2 limes", 2, 0],
              ["salt", 2, 0],
              [" Rice", 2, 0],
              ["Rice", 2, 0],
            ],
          );
          assert.deepEqual(preview.ingredients[1]?.sources, [
            { id: firstEggs, date: start, line: 2, pantryExcluded: false },
            { id: secondEggs, date: start, line: 3, pantryExcluded: false },
            { id: pantryEggs, date: start, line: 4, pantryExcluded: false },
            {
              id: lineId("2032-01-06", soup.version, 2),
              date: "2032-01-06",
              line: 2,
              pantryExcluded: false,
            },
            {
              id: lineId("2032-01-06", soup.version, 3),
              date: "2032-01-06",
              line: 3,
              pantryExcluded: false,
            },
            {
              id: lineId("2032-01-06", soup.version, 4),
              date: "2032-01-06",
              line: 4,
              pantryExcluded: false,
            },
          ]);

          const review = { ...reviewRequest, pantryExcludedIds: [pantryEggs] };
          const reviewed = yield* dinners.reviewWeekGroceries({ payload: review });
          assert.notEqual(reviewed.reviewVersion, preview.reviewVersion);
          assert.deepEqual(
            reviewed.ingredients
              .flatMap(({ sources }) => sources)
              .filter(({ pantryExcluded }) => pantryExcluded)
              .map(({ id }) => id),
            [pantryEggs],
          );

          const payload = {
            ...review,
            requestId: "week-1",
            reviewVersion: reviewed.reviewVersion,
            selectedIds: [secondEggs, firstEggs, rice],
          };

          assert.deepEqual(
            yield* Effect.flip(
              dinners.commitWeekGroceries({ payload: { ...payload, pantryExcludedIds: [] } }),
            ),
            new WeekGroceriesChanged({ listId }),
          );

          for (const id of [pantryEggs, unknown]) {
            const error = yield* Effect.flip(
              dinners.commitWeekGroceries({
                payload: { ...payload, selectedIds: [firstEggs, id] },
              }),
            );

            assert.deepEqual(error, new InvalidWeekGroceries({ reason: "selection" }));
          }

          const receipt = yield* dinners.commitWeekGroceries({ payload });
          assert.deepEqual(
            receipt.added.map(({ ingredientId }) => ingredientId),
            [secondEggs, firstEggs, rice],
          );
          const current = yield* lists.get({ params });
          assert.deepEqual(
            current.items.map(({ text }) => text),
            ["Salt", "Salt", "2 eggs", "2 eggs", "Rice", "Rice"],
          );
          assert.deepEqual(
            current.items.slice(2, 5).map(({ id }) => id),
            receipt.added.map(({ itemId }) => itemId),
          );
          yield* dinners.set({
            params: { date: start },
            payload: { version: first.version, dinner: null },
          });
          yield* meals.update({
            params: { mealId: meal.id },
            payload: { ...meal, ingredients: ["Beans"], version: soup.version },
          });

          for (const { id: itemId, version } of current.items) {
            yield* lists.removeItem({ params: { ...params, itemId }, query: { version } });
          }

          yield* lists.remove({ params, query: { version: current.version } });

          return { payload, receipt };
        }).pipe(Effect.provide(server(url)));

        yield* Effect.gen(function* () {
          const { dinners, lists } = yield* client;
          assert.deepEqual(yield* dinners.commitWeekGroceries({ payload }), receipt);
          assert.deepEqual(
            yield* Effect.flip(
              dinners.commitWeekGroceries({
                payload: { ...payload, selectedIds: payload.selectedIds.toReversed() },
              }),
            ),
            new Conflict({ id: payload.requestId }),
          );
          assert.deepEqual(
            yield* Effect.flip(
              dinners.commitWeekGroceries({ payload: { ...payload, listId: "other" } }),
            ),
            new Conflict({ id: payload.requestId }),
          );
          assert.deepEqual(
            yield* Effect.flip(
              dinners.commitWeekGroceries({ payload: { ...payload, requestId: "fresh" } }),
            ),
            new NotFound({ id: listId }),
          );
          assert.deepEqual((yield* lists.get({ params: { listId: "other" } })).items, []);
        }).pipe(Effect.provide(server(url)));
      }),
  );

  it.effect("rejects stale plan, meal and list state and serializes concurrent commits", () =>
    Effect.gen(function* () {
      const url = yield* database;
      yield* Effect.gen(function* () {
        const { dinners, meals, lists } = yield* client;
        const soup = yield* meals.create({ payload: meal });
        yield* lists.create({ payload: { id: listId, name: "Groceries" } });
        yield* dinners.set({
          params: { date: start },
          payload: { version: null, dinner: mealDinner },
        });
        const review = dinners.reviewWeekGroceries({ payload: reviewRequest });
        const first = yield* review;

        const send = (reviewVersion: string, selectedId: string, requestId = "commit") =>
          dinners.commitWeekGroceries({
            payload: { ...reviewRequest, requestId, selectedIds: [selectedId], reviewVersion },
          });

        const stale = new WeekGroceriesChanged({ listId });

        yield* dinners.set({
          params: { date: "2032-01-07" },
          payload: { version: null, dinner: { kind: "text", text: "Leftovers" } },
        });
        const originalEggs = lineId(start, soup.version, 2);
        assert.deepEqual(yield* Effect.flip(send(first.reviewVersion, originalEggs)), stale);
        const planned = yield* review;

        const updated = yield* meals.update({
          params: { mealId: meal.id },
          payload: { ...meal, ingredients: meal.ingredients.toReversed(), version: soup.version },
        });

        assert.deepEqual(yield* Effect.flip(send(planned.reviewVersion, originalEggs)), stale);
        assert.deepEqual(
          yield* Effect.flip(
            dinners.reviewWeekGroceries({
              payload: { ...reviewRequest, pantryExcludedIds: [originalEggs] },
            }),
          ),
          new InvalidWeekGroceries({ reason: "pantry" }),
        );
        const firstEggs = lineId(start, updated.version, 5);
        const twoLimes = lineId(start, updated.version, 4);
        const afterRecipe = yield* review;
        yield* lists.addItem({ params, payload: { id: "other-device", text: "2 eggs" } });
        assert.deepEqual(yield* Effect.flip(send(afterRecipe.reviewVersion, firstEggs)), stale);
        assert.deepEqual(
          (yield* lists.get({ params })).items.map(({ text }) => text),
          ["2 eggs"],
        );
        const afterListEdit = yield* review;
        assert.equal(
          afterListEdit.ingredients.find(({ text }) => text === "2 eggs")?.activeMatchCount,
          1,
        );

        const operation = send(afterListEdit.reviewVersion, firstEggs);
        const [a, b] = yield* Effect.all([operation, operation], { concurrency: "unbounded" });
        assert.deepEqual(a, b);

        const afterCommit = yield* review;

        const [firstCommit, secondCommit] = yield* Effect.all(
          [
            Effect.result(send(afterCommit.reviewVersion, twoLimes, "competing-one")),
            Effect.result(send(afterCommit.reviewVersion, twoLimes, "competing-two")),
          ],
          { concurrency: "unbounded" },
        );

        const [winner, loser] = Result.isSuccess(firstCommit)
          ? [firstCommit, secondCommit]
          : [secondCommit, firstCommit];

        assert.equal(winner._tag, "Success");
        assert.deepEqual(loser, Result.fail(stale));
        assert.deepEqual(
          (yield* lists.get({ params })).items.map(({ text }) => text),
          ["2 eggs", "2 eggs", "2 limes"],
        );
      }).pipe(Effect.provide(server(url)));
    }),
  );

  it.effect("commits more than 100 selected lines in one ordered operation", () =>
    Effect.gen(function* () {
      const url = yield* database;
      yield* Effect.gen(function* () {
        const { dinners, meals, lists } = yield* client;

        const repeated = yield* meals.create({
          payload: { ...meal, ingredients: Array.from({ length: 100 }, () => "2 eggs") },
        });

        yield* lists.create({ payload: { id: listId, name: "Groceries" } });

        for (const date of [start, "2032-01-02"]) {
          yield* dinners.set({
            params: { date },
            payload: { version: null, dinner: mealDinner },
          });
        }

        const review = yield* dinners.reviewWeekGroceries({ payload: reviewRequest });
        assert.lengthOf(review.ingredients, 1);
        assert.equal(review.ingredients[0]?.count, 200);

        const selectedIds = review.ingredients
          .flatMap(({ sources }) => sources.map(({ id }) => id))
          .slice(0, 101);

        const payload = {
          ...reviewRequest,
          requestId: "full-week",
          reviewVersion: review.reviewVersion,
          selectedIds,
        };

        const overLimit = Array.from({ length: 701 }, (_, index) =>
          lineId(`2032-01-0${Math.floor(index / 100) + 1}`, repeated.version, (index % 100) + 1),
        );

        const http = yield* HttpClient.HttpClient;

        for (const request of [
          HttpClientRequest.post("/api/dinner-groceries/review").pipe(
            HttpClientRequest.bodyJsonUnsafe({ ...reviewRequest, pantryExcludedIds: overLimit }),
          ),
          HttpClientRequest.post("/api/dinner-groceries/commit").pipe(
            HttpClientRequest.bodyJsonUnsafe({ ...payload, selectedIds: overLimit }),
          ),
        ]) {
          const rejected = yield* http.execute(request);
          assert.equal(rejected.status, 400);
          assert.equal(yield* rejected.text, "");
        }

        assert.deepEqual(
          yield* Effect.flip(
            dinners.commitWeekGroceries({
              payload: {
                ...payload,
                selectedIds: [
                  ...selectedIds.slice(0, -1),
                  lineId("2032-01-08", repeated.version, 1),
                ],
              },
            }),
          ),
          new InvalidWeekGroceries({ reason: "selection" }),
        );
        assert.deepEqual((yield* lists.get({ params })).items, []);

        const receipt = yield* dinners.commitWeekGroceries({ payload });
        assert.deepEqual(
          receipt.added.map(({ ingredientId }) => ingredientId),
          selectedIds,
        );
        assert.equal(new Set(receipt.added.map(({ itemId }) => itemId)).size, 101);
        assert.deepEqual(
          (yield* lists.get({ params })).items.map(({ id, text }) => [id, text]),
          receipt.added.map(({ itemId }) => [itemId, "2 eggs"]),
        );
        assert.deepEqual(yield* dinners.commitWeekGroceries({ payload }), receipt);
      }).pipe(Effect.provide(server(url)));
    }),
  );

  it.effect("rolls back earlier insert groups if a later group conflicts", () =>
    Effect.gen(function* () {
      const url = yield* database;

      const store = ListStore.layer.pipe(
        Layer.provide([
          layerUrl(url),
          Layer.succeed(HouseholdChanges, { notify: Effect.void, changes: Stream.empty }),
        ]),
      );

      yield* Effect.gen(function* () {
        const lists = yield* ListStore;
        yield* lists.create(listId, "Groceries");
        const existing = yield* lists.addItem(listId, { id: "already-used", text: "Rice" });

        const entries = Array.from({ length: 16 }, (_, index) => ({
          id: `approved-${index}`,
          text: "2 eggs",
        }));

        assert.deepEqual(
          yield* Effect.flip(
            lists.addReviewedItems(listId, () => Effect.succeed([...entries, existing])),
          ),
          new Conflict({ id: existing.id }),
        );
        assert.deepEqual((yield* lists.get(listId)).items, [existing]);
      }).pipe(Effect.provide(store));
    }),
  );
});

if (pg !== undefined) {
  it.live(
    "holds the Postgres dinner plan lock through weekly grocery commit",
    () =>
      Effect.gen(function* () {
        const url = yield* isolatedPostgresUrl(pg);

        const blocker = Layer.fresh(ListStore.layer).pipe(
          Layer.provide(
            Layer.succeed(HouseholdChanges, { notify: Effect.void, changes: Stream.empty }),
          ),
          Layer.provideMerge(clientLayer(url)),
        );

        yield* Effect.gen(function* () {
          const { dinners, meals, lists } = yield* client;
          const listStore = yield* ListStore;
          const sql = yield* SqlClient.SqlClient;
          const soup = yield* meals.create({ payload: meal });
          yield* lists.create({ payload: { id: listId, name: "Groceries" } });
          yield* dinners.set({
            params: { date: start },
            payload: { version: null, dinner: mealDinner },
          });

          const { reviewVersion } = yield* dinners.reviewWeekGroceries({ payload: reviewRequest });
          const ingredientId = lineId(start, soup.version, 1);
          const date = "2032-01-07";
          const dinner = { kind: "text", text: "Leftovers" } as const;

          const waitForBlockedBackend = (blockerPid: number, failure: string) =>
            sql<{ pid: number }>`
              SELECT DISTINCT pid FROM pg_locks
              WHERE NOT granted AND ${blockerPid} = ANY(pg_blocking_pids(pid))
            `.pipe(
              Effect.map((rows) => rows[0]?.pid),
              Effect.repeat({
                while: (pid) => pid === undefined,
                schedule: Schedule.spaced("20 millis"),
              }),
              Effect.timeoutOrElse({
                duration: "4 seconds",
                orElse: () => Effect.die(new Error(failure)),
              }),
            );

          const { commit, insert } = yield* sql.withTransaction(
            Effect.gen(function* () {
              yield* listStore.addReviewedItems(listId, () => Effect.succeed([]));
              const [backend] = yield* sql<{ pid: number }>`SELECT pg_backend_pid() AS pid`;
              assert.isDefined(backend);

              const commit = yield* dinners
                .commitWeekGroceries({
                  payload: {
                    ...reviewRequest,
                    requestId: "lock-plan",
                    reviewVersion,
                    selectedIds: [ingredientId],
                  },
                })
                .pipe(Effect.forkScoped);

              const commitPid = yield* waitForBlockedBackend(
                backend.pid,
                "Grocery commit did not wait for the destination lock",
              );

              assert.isDefined(commitPid);

              const insert = yield* dinners
                .set({
                  params: { date },
                  payload: { version: null, dinner },
                })
                .pipe(Effect.forkScoped);

              yield* waitForBlockedBackend(
                commitPid,
                "Empty-slot dinner insert did not wait for the grocery commit",
              );

              return { commit, insert };
            }),
          );

          const [receipt, saved] = yield* Effect.all([Fiber.join(commit), Fiber.join(insert)], {
            concurrency: "unbounded",
          }).pipe(Effect.timeout("4 seconds"));

          assert.deepEqual(
            receipt.added.map((item) => item.ingredientId),
            [ingredientId],
          );
          assert.deepEqual(saved.dinner, dinner);
        }).pipe(Effect.provide([server(url), blocker]));
      }),
    15_000,
  );
}
