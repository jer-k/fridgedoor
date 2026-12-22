import { Context, Effect, Layer, Ref } from "effect";
import { SqlClient } from "effect/sql";
import { HouseholdChanges } from "../../src/changes/household-changes.ts";
import { WeekGroceriesService } from "../../src/dinners/groceries-service.ts";
import { WeekGroceriesStore } from "../../src/dinners/groceries-store.ts";
import { DinnerStore } from "../../src/dinners/store.ts";
import { ListStore } from "../../src/lists/store.ts";
import { layerUrl } from "../../src/node/database.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

class Publications extends Context.Service<Publications, Ref.Ref<number>>()("test/MealEvents") {}

const countedChanges = Layer.effect(
  HouseholdChanges,
  Effect.gen(function* () {
    const source = yield* HouseholdChanges;
    const count = yield* Publications;
    const sql = yield* SqlClient.SqlClient;

    return {
      ...source,
      notify: source.notify.pipe(Effect.andThen(sql.afterCommit(Ref.update(count, (n) => n + 1)))),
    };
  }),
);

const stores = (url: string) =>
  WeekGroceriesService.layer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(DinnerStore.layer, ListStore.layer, WeekGroceriesStore.layer),
    ),
    Layer.provide(countedChanges),
    Layer.provideMerge(Layer.effect(Publications, Ref.make(0))),
    Layer.provideMerge(layerUrl(url)),
  );

const pg = process.env["TEST_DATABASE_URL"];

export const databases = [
  { dialect: "SQLite", fixtureLayer: stores(":memory:") },
  ...(pg === undefined
    ? []
    : [
        {
          dialect: "Postgres",
          fixtureLayer: Layer.unwrap(Effect.map(isolatedPostgresUrl(pg), stores)),
        },
      ]),
];

export const start = "2032-12-27";

export const listId = "groceries";

export const mealId = "soup";

export const recipe = { name: "Soup", ingredients: ["2 eggs", "2 eggs", "Salt", "Milk"] };

export const mealDinner = { kind: "meal", mealId } as const;

export const textDinner = (text: string) => ({ kind: "text", text }) as const;

export const fixture = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const dinners = yield* DinnerStore;
  const lists = yield* ListStore;
  const groceries = yield* WeekGroceriesService;
  const publications = Ref.get(yield* Publications);

  return { sql, dinners, lists, groceries, publications };
});

export const weekFixture = Effect.gen(function* () {
  const f = yield* fixture;
  const meal = yield* f.dinners.createMeal(mealId, recipe);
  const day = yield* f.dinners.setDinner(start, { version: null, dinner: mealDinner });
  const list = yield* f.lists.create(listId, "Groceries");
  const id = (line: number) => `${start}-${meal.version}-${line}`;
  const request = { start, listId, pantryExcludedIds: [id(4)] };
  const review = yield* f.groceries.review(request);

  const payload = {
    ...request,
    requestId: "week",
    selectedIds: [id(3), id(2), id(1)],
    reviewVersion: review.reviewVersion,
  };

  return { ...f, meal, day, list, payload, id, review };
});
