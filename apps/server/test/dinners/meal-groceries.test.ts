import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import { Effect, Layer } from "effect";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientError,
  HttpClientRequest,
  HttpRouter,
} from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { apiLayer } from "../../src/api.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const idleScheduler = SyncScheduler.layer({
  concurrency: 2,
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

const server = (url: string) =>
  HttpRouter.serve(apiLayer(idleScheduler), {
    disableListenLog: true,
    disableLogger: true,
  }).pipe(
    Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive, layerUrl(url)]),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );

const ingredients = [
  "1 can beans",
  "3 limes",
  "4 limes",
  "4 limes",
  "6 tortillas",
  "3 Limes",
  " 3 limes",
];

const pg = process.env["TEST_DATABASE_URL"];

describe.each([
  { dialect: "SQLite", database: Effect.succeed(":memory:") },
  ...(pg === undefined ? [] : [{ dialect: "Postgres", database: isolatedPostgresUrl(pg) }]),
])("Meal to groceries HTTP flow on $dialect", ({ database }) => {
  it.effect("reviews a meal and replays the exact batch after losing the first response", () =>
    Effect.gen(function* () {
      const url = yield* database;

      yield* Effect.gen(function* () {
        const { meals, lists } = yield* HttpApiClient.make(FridgedoorApi);
        const http = yield* HttpClient.HttpClient;

        const created = yield* meals.create({
          payload: { id: "tacos", name: "Bean tacos", ingredients },
        });

        const groceries = yield* lists.create({ payload: { id: "groceries", name: "Groceries" } });
        const market = yield* lists.create({ payload: { id: "market", name: "Market" } });
        const params = { listId: groceries.id };

        const active = yield* lists.addItem({
          params,
          payload: { id: "on-list", text: "3 limes" },
        });

        const bought = yield* lists.addItem({
          params,
          payload: { id: "bought", text: "6 tortillas" },
        });

        const checked = yield* lists.updateItem({
          params: { ...params, itemId: bought.id },
          payload: { ...bought, checked: true },
        });

        const meal = yield* meals.get({ params: { mealId: created.id } });
        const destinations = yield* lists.list();
        const list = yield* lists.get({ params });
        assert.deepEqual(meal, created);
        assert.deepEqual(meal.ingredients, ingredients);
        assert.deepEqual(destinations, [groceries, market]);
        assert.deepEqual(list.items, [active, checked]);

        const pantry = new Set(["1 can beans"]);

        const payload = {
          requestId: "reviewed-tacos",
          skipActiveDuplicates: true,
          items: meal.ingredients.flatMap((text, index) =>
            pantry.has(text) ? [] : [{ id: `ingredient-${index}`, text }],
          ),
        };

        const post = HttpClientRequest.post(`/api/lists/${groceries.id}/items/batch`).pipe(
          HttpClientRequest.bodyText(JSON.stringify(payload), "application/json"),
        );

        const droppedResponse = new HttpClientError.HttpClientError({
          reason: new HttpClientError.TransportError({
            request: post,
            description: "Response lost",
          }),
        });

        assert.equal(
          yield* Effect.flip(http.execute(post).pipe(Effect.andThen(Effect.fail(droppedResponse)))),
          droppedResponse,
        );

        const committed = yield* lists.get({ params });
        assert.deepEqual(
          committed.items.map(({ id, text, checked }) => ({ id, text, checked })),
          [
            { id: active.id, text: "3 limes", checked: false },
            { id: "ingredient-2", text: "4 limes", checked: false },
            { id: "ingredient-4", text: "6 tortillas", checked: false },
            { id: "ingredient-5", text: "3 Limes", checked: false },
            { id: "ingredient-6", text: " 3 limes", checked: false },
            { id: bought.id, text: "6 tortillas", checked: true },
          ],
        );

        const expected = {
          added: ["ingredient-2", "ingredient-4", "ingredient-5", "ingredient-6"],
          skipped: ["ingredient-1", "ingredient-3"],
        };

        assert.deepEqual(yield* lists.addItems({ params, payload }), expected);

        const added = committed.items.find(({ id }) => id === "ingredient-2");
        assert.isDefined(added);
        yield* lists.updateItem({
          params: { ...params, itemId: added.id },
          payload: { ...added, checked: true },
        });
        const afterCheck = yield* lists.get({ params });
        assert.deepEqual(yield* lists.addItems({ params, payload }), expected);
        assert.deepEqual(yield* lists.get({ params }), afterCheck);

        assert.deepEqual(
          yield* Effect.flip(
            lists.addItems({
              params,
              payload: { ...payload, items: [...payload.items].reverse() },
            }),
          ),
          new Conflict({ id: payload.requestId }),
        );
        assert.deepEqual(
          yield* Effect.flip(
            lists.addItems({ params, payload: { ...payload, requestId: "another-send" } }),
          ),
          new Conflict({ id: "ingredient-2" }),
        );
        assert.deepEqual(
          yield* Effect.flip(lists.addItems({ params: { listId: "missing" }, payload })),
          new NotFound({ id: "missing" }),
        );
        assert.deepEqual(yield* lists.get({ params }), afterCheck);
        assert.deepEqual((yield* lists.get({ params: { listId: market.id } })).items, []);
      }).pipe(Effect.provide(server(url)));
    }),
  );
});
