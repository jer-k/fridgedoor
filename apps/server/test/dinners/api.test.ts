import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it, layer } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import { InvalidDinnerRange, dinnerRangeLimit, type DinnerWrite } from "@fridgedoor/domain/dinners";
import { Effect, Layer, Option, Result, Stream } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiLayer } from "../../src/api.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { NodeSyncScheduler } from "../../src/node/sync-driver.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const isolatedDatabase = Effect.fn(function* (pg: string | undefined) {
  if (pg !== undefined) return yield* isolatedPostgresUrl(pg);

  const directory = yield* Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-dinner-test-"))),
    (path) => Effect.promise(() => rm(path, { recursive: true, force: true })),
  );

  return join(directory, "household.sqlite");
});

const server = (url: string) =>
  HttpRouter.serve(apiLayer(NodeSyncScheduler), {
    disableListenLog: true,
    disableLogger: true,
  }).pipe(
    Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive, layerUrl(url)]),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );

const textDinner = (text: string, version: DinnerWrite["version"] = null): DinnerWrite => ({
  version,
  dinner: { kind: "text", text },
});

const tacos = {
  id: "bean-tacos",
  name: "Bean tacos",
  ingredients: ["  1 can beans", "6 tortillas", "2 cans beans", "6 tortillas"],
};

const pg = process.env["TEST_DATABASE_URL"];

describe.each([
  { dialect: "SQLite", url: undefined },
  ...(pg === undefined ? [] : [{ dialect: "Postgres", url: pg }]),
])("Dinner API on $dialect", ({ url }) => {
  it.effect(
    "keeps dinner dates, meal references and cleared revisions across server restarts",
    () =>
      Effect.gen(function* () {
        const database = yield* isolatedDatabase(url);
        const saturday = { date: "2026-03-07" };
        const sunday = { date: "2026-03-08" };
        const monday = { date: "2026-03-09" };
        const tuesday = { date: "2026-03-10" };

        const before = yield* Effect.gen(function* () {
          const api = yield* HttpApiClient.make(FridgedoorApi);
          const payload = textDinner("Leftovers 🥘");

          const [meal, response] = yield* api.meals.create({
            payload: tacos,
            responseMode: "decoded-and-response",
          });

          assert.equal(response.status, 201);
          assert.deepInclude(meal, tacos);

          const leftovers = yield* api.dinners.set({ params: saturday, payload });

          const linked = yield* api.dinners.set({
            params: sunday,
            payload: { version: null, dinner: { kind: "meal", mealId: meal.id } },
          });

          const temporary = yield* api.dinners.set({ params: monday, payload });
          const clear = { version: temporary.version, dinner: null };
          const cleared = yield* api.dinners.set({ params: monday, payload: clear });

          assert.isNotNull(cleared.version);
          assert.notEqual(cleared.version, temporary.version);
          assert.deepEqual(yield* api.dinners.set({ params: monday, payload: clear }), cleared);
          yield* api.dinners.set({ params: tuesday, payload });

          return { meal, leftovers, linked, cleared };
        }).pipe(Effect.provide(server(database)));

        yield* Effect.gen(function* () {
          const api = yield* HttpApiClient.make(FridgedoorApi);

          assert.deepEqual(yield* api.dinners.get({ params: saturday }), before.leftovers);
          assert.deepEqual(yield* api.meals.get({ params: { mealId: tacos.id } }), before.meal);
          assert.deepEqual(
            yield* api.dinners.list({ query: { from: "2026-03-06", to: tuesday.date } }),
            [
              { date: "2026-03-06", version: null, dinner: null },
              before.leftovers,
              before.linked,
              before.cleared,
            ],
          );
          assert.deepEqual(
            yield* api.dinners.set({
              params: sunday,
              payload: { version: null, dinner: { kind: "meal", mealId: tacos.id } },
            }),
            before.linked,
          );
          assert.instanceOf(
            yield* api.dinners
              .set({ params: monday, payload: textDinner("Leftovers 🥘") })
              .pipe(Effect.flip),
            Conflict,
          );
        }).pipe(Effect.provide(server(database)));
      }),
  );

  const testServer = Layer.unwrap(Effect.map(isolatedDatabase(url), server));

  layer(testServer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect(
      "allows one concurrent writer per date revision and keeps unrelated dates independent",
      () =>
        Effect.gen(function* () {
          const api = yield* HttpApiClient.make(FridgedoorApi);
          const params = { date: "2026-12-10" };
          const other = { date: "2026-12-11" };
          const empty = { date: params.date, version: null, dinner: null };

          assert.deepEqual(yield* api.dinners.get({ params }), empty);
          assert.deepEqual(
            yield* api.dinners.set({ params, payload: { version: null, dinner: null } }),
            empty,
          );

          const initial = textDinner("Leftovers");

          const created = yield* Effect.all(
            [initial, textDinner("Soup")].map((payload) =>
              api.dinners.set({ params, payload }).pipe(Effect.result),
            ),
            { concurrency: "unbounded" },
          );

          assert.lengthOf(created.filter(Result.isSuccess), 1);
          assert.instanceOf(created.find(Result.isFailure)?.failure, Conflict);

          const first = yield* api.dinners.get({ params });
          const unrelated = yield* api.dinners.set({ params: other, payload: initial });

          const edits = [
            textDinner("Stir-fry", first.version),
            textDinner("Baked potatoes", first.version),
          ];

          const edited = yield* Effect.all(
            edits.map((payload) => api.dinners.set({ params, payload }).pipe(Effect.result)),
            { concurrency: "unbounded" },
          );

          const winner = edited.find(Result.isSuccess);
          const replay = edits[edited.findIndex(Result.isSuccess)];

          assert.isDefined(winner);
          assert.isDefined(replay);
          assert.instanceOf(edited.find(Result.isFailure)?.failure, Conflict);
          assert.deepEqual(yield* api.dinners.get({ params }), winner.success);
          assert.deepEqual(yield* api.dinners.set({ params, payload: replay }), winner.success);
          assert.deepEqual(yield* api.dinners.get({ params: other }), unrelated);

          const cleared = yield* api.dinners.set({
            params,
            payload: { dinner: null, version: winner.success.version },
          });

          yield* api.dinners.set({ params, payload: { ...replay, version: cleared.version } });

          assert.instanceOf(
            yield* api.dinners.set({ params, payload: replay }).pipe(Effect.flip),
            Conflict,
          );
        }),
    );

    it.effect(
      "deduplicates meal creates, rejects stale edits and resolves the meal on every linked date",
      () =>
        Effect.gen(function* () {
          const api = yield* HttpApiClient.make(FridgedoorApi);
          const params = { mealId: tacos.id };
          const create = api.meals.create({ payload: tacos });
          const [meal, retry] = yield* Effect.all([create, create], { concurrency: "unbounded" });

          assert.deepEqual(retry, meal);
          assert.instanceOf(
            yield* api.meals
              .create({ payload: { ...tacos, name: "Other tacos" } })
              .pipe(Effect.flip),
            Conflict,
          );

          const other = yield* api.meals.create({ payload: { id: "Soup", name: "Soup" } });

          assert.deepEqual(other.ingredients, []);

          const dates = ["2026-12-10", "2026-12-11"];

          const slots = yield* Effect.forEach(dates, (date) =>
            api.dinners.set({
              params: { date },
              payload: { version: null, dinner: { kind: "meal", mealId: meal.id } },
            }),
          );

          const edits = [
            {
              name: "Spicy bean tacos",
              ingredients: ["Chili", ...tacos.ingredients],
              version: meal.version,
            },
            {
              name: "Mild bean tacos",
              ingredients: [...tacos.ingredients, "Avocado"],
              version: meal.version,
            },
          ];

          const results = yield* Effect.all(
            edits.map((payload) => api.meals.update({ params, payload }).pipe(Effect.result)),
            { concurrency: "unbounded" },
          );

          const winner = results.find(Result.isSuccess);
          const replay = edits[results.findIndex(Result.isSuccess)];

          assert.isDefined(winner);
          assert.isDefined(replay);
          assert.instanceOf(results.find(Result.isFailure)?.failure, Conflict);
          assert.notEqual(winner.success.version, meal.version);
          assert.deepEqual(yield* api.meals.update({ params, payload: replay }), winner.success);
          assert.deepEqual(yield* api.meals.list(), [other, winner.success]);
          assert.deepEqual(
            yield* api.dinners.list({ query: { from: "2026-12-10", to: "2026-12-12" } }),
            slots.map((slot) => ({
              ...slot,
              dinner: { kind: "meal" as const, meal: winner.success },
            })),
          );
          assert.instanceOf(yield* create.pipe(Effect.flip), Conflict);
        }),
    );

    it.effect(
      "validates date bounds, conditional writes and meal details at the HTTP boundary",
      () =>
        Effect.gen(function* () {
          const api = yield* HttpApiClient.make(FridgedoorApi);
          const http = yield* HttpClient.HttpClient;

          for (const date of ["2026-02-29", "2026-3-08", "2026-03-08T00%3A00%3A00Z"]) {
            assert.equal((yield* http.get(`/api/dinners/${date}`)).status, 400);
          }

          for (const to of ["2028-02-28", "2028-02-29", "2028-04-01"]) {
            const query = { from: "2028-02-29", to };
            const error = yield* api.dinners.list({ query }).pipe(Effect.flip);

            assert.instanceOf(error, InvalidDinnerRange);
          }

          const dates = yield* api.dinners.list({
            query: { from: "2028-02-29", to: "2028-03-31" },
          });

          assert.lengthOf(dates, dinnerRangeLimit);
          assert.equal(dates[0]?.date, "2028-02-29");
          assert.equal(dates.at(-1)?.date, "2028-03-30");

          const params = { date: "2026-03-08" };

          const missing = yield* api.dinners
            .set({
              params,
              payload: { version: null, dinner: { kind: "meal", mealId: "missing" } },
            })
            .pipe(Effect.flip);

          assert.instanceOf(missing, NotFound);
          assert.deepEqual(yield* api.dinners.get({ params }), {
            ...params,
            version: null,
            dinner: null,
          });

          const badDinner = HttpClientRequest.put(`/api/dinners/${params.date}`);
          const badMeal = HttpClientRequest.post("/api/meals");

          for (const request of [
            badDinner.pipe(HttpClientRequest.bodyJsonUnsafe({ dinner: null })),
            badDinner.pipe(HttpClientRequest.bodyJsonUnsafe(textDinner("   "))),
            badDinner.pipe(HttpClientRequest.bodyJsonUnsafe(textDinner("Leftovers", "bogus"))),
            badMeal.pipe(HttpClientRequest.bodyJsonUnsafe({ ...tacos, id: "bad/id" })),
            badMeal.pipe(
              HttpClientRequest.bodyJsonUnsafe({ ...tacos, ingredients: ["beans\nrice"] }),
            ),
            badMeal.pipe(
              HttpClientRequest.bodyJsonUnsafe({ ...tacos, ingredients: ["beans\u0085rice"] }),
            ),
            badMeal.pipe(
              HttpClientRequest.bodyJsonUnsafe({ ...tacos, ingredients: Array(101).fill("beans") }),
            ),
          ]) {
            assert.equal((yield* http.execute(request)).status, 400);
          }
        }),
    );

    it.effect(
      "publishes committed dinner and meal changes once, with no notifications for replays",
      () =>
        Effect.gen(function* () {
          const api = yield* HttpApiClient.make(FridgedoorApi);
          const stream = yield* api.changes.stream();
          const pull = yield* Stream.toPull(stream);

          assert.deepEqual(yield* pull, ["ready"]);

          const meal = yield* api.meals.create({ payload: tacos });

          assert.deepEqual(yield* pull, ["changed"]);

          const params = { date: "2026-12-10" };
          const payload = { version: null, dinner: { kind: "meal", mealId: meal.id } } as const;
          const slot = yield* api.dinners.set({ params, payload });

          assert.deepEqual(yield* pull, ["changed"]);

          const edit = { name: "Soft tacos", version: meal.version };
          const updated = yield* api.meals.update({ params: { mealId: meal.id }, payload: edit });

          assert.deepEqual(yield* pull, ["changed"]);
          assert.deepEqual(yield* api.dinners.get({ params }), {
            ...slot,
            dinner: { kind: "meal", meal: updated },
          });

          const clear = { dinner: null, version: slot.version };
          const cleared = yield* api.dinners.set({ params, payload: clear });

          assert.deepEqual(yield* pull, ["changed"]);
          assert.deepEqual(yield* api.dinners.set({ params, payload: clear }), cleared);
          assert.deepEqual(
            yield* api.dinners.set({ params, payload: { ...clear, version: cleared.version } }),
            cleared,
          );
          assert.deepEqual(
            yield* api.meals.update({ params: { mealId: meal.id }, payload: edit }),
            updated,
          );
          assert.instanceOf(
            yield* api.dinners.set({ params, payload }).pipe(Effect.flip),
            Conflict,
          );
          assert.isTrue(Option.isNone(yield* pull.pipe(Effect.timeoutOption("150 millis"))));
        }),
    );
  });
});
