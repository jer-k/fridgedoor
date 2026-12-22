import { Context, Effect, Layer, Ref } from "effect";
import { SqlClient } from "effect/sql";
import { HouseholdChanges } from "../../src/changes/household-changes.ts";
import { ListStore } from "../../src/lists/store.ts";
import { layerUrl } from "../../src/node/database.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

class Publications extends Context.Service<Publications, Ref.Ref<number>>()(
  "test/ListPublications",
) {}

const countedChanges = Layer.effect(
  HouseholdChanges,
  Effect.gen(function* () {
    const changes = yield* HouseholdChanges;
    const count = yield* Publications;
    const sql = yield* SqlClient.SqlClient;

    return {
      ...changes,
      notify: changes.notify.pipe(Effect.andThen(sql.afterCommit(Ref.update(count, (n) => n + 1)))),
    };
  }),
);

const stores = (url: string) =>
  ListStore.layer.pipe(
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

export const fixture = Effect.gen(function* () {
  const store = yield* ListStore;
  const sql = yield* SqlClient.SqlClient;
  const count = yield* Publications;

  return { store, sql, publications: Ref.get(count) };
});

export const milk = { id: "a", text: "milk" };

export const firstBatch = {
  requestId: "first",
  items: [milk, { id: "b", text: "tea" }],
  skipActiveDuplicates: true,
};

export const secondBatch = {
  requestId: "second",
  items: [
    { id: "c", text: "milk" },
    { id: "d", text: "soup" },
  ],
  skipActiveDuplicates: true,
};
