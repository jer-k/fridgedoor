import { Clock, Context, Effect, Layer, Ref } from "effect";
import { SqlClient } from "effect/sql";
import { HouseholdChanges } from "../../src/changes/household-changes.ts";
import { KitchenTimerStore } from "../../src/kitchen-timers/store.ts";
import { kitchenTimersTable } from "../../src/migrations/kitchen-timers.ts";
import { layerUrl } from "../../src/node/database.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

class Publications extends Context.Service<Publications, Ref.Ref<number>>()(
  "test/KitchenTimerPublications",
) {}

class WallTime extends Context.Service<WallTime, Ref.Ref<number>>()("test/KitchenTimerWallTime") {}

export const epoch = 1_800_000_000_000;

const controlledTime = Layer.effect(
  Clock.Clock,
  Effect.gen(function* () {
    const live = yield* Clock.Clock;
    const wall = yield* WallTime;
    const millis = () => Ref.getUnsafe(wall);
    const nanos = () => BigInt(millis()) * 1_000_000n;

    return {
      currentTimeMillisUnsafe: millis,
      currentTimeMillis: Effect.sync(millis),
      currentTimeNanosUnsafe: nanos,
      currentTimeNanos: Effect.sync(nanos),
      monotonicTimeNanosUnsafe: () => live.monotonicTimeNanosUnsafe(),
      monotonicTimeNanos: live.monotonicTimeNanos,
      sleep: (duration) => live.sleep(duration),
    } satisfies Clock.Clock;
  }),
);

const countedChanges = Layer.effect(
  HouseholdChanges,
  Effect.gen(function* () {
    const source = yield* HouseholdChanges;
    const sql = yield* SqlClient.SqlClient;
    const count = yield* Publications;

    return {
      ...source,
      notify: source.notify.pipe(Effect.andThen(sql.afterCommit(Ref.update(count, (n) => n + 1)))),
    };
  }),
);

const fixture = (url: string) =>
  KitchenTimerStore.layer.pipe(
    Layer.provide(countedChanges),
    Layer.provideMerge(layerUrl(url)),
    Layer.provideMerge(Layer.effect(Publications, Ref.make(0))),
    Layer.provide(controlledTime),
    Layer.provideMerge(Layer.effect(WallTime, Ref.make(epoch))),
  );

const pg = process.env["TEST_DATABASE_URL"];

export const kitchenTimerDatabases = [
  { dialect: "SQLite", fixtureLayer: fixture(":memory:") },
  ...(pg === undefined
    ? []
    : [
        {
          dialect: "Postgres",
          fixtureLayer: Layer.unwrap(Effect.map(isolatedPostgresUrl(pg), fixture)),
        },
      ]),
];

export const timer = { id: "pasta", name: "Pasta", durationMs: 2 };

export interface StoredTimer {
  readonly id: string;
  readonly name: string | null;
  readonly duration_ms: number | null;
  readonly state: string;
  readonly deadline_ms: number | string | null;
  readonly remaining_ms: number | string | null;
  readonly previous_version: string | null;
  readonly version: string;
}

export const timerFixture = Effect.gen(function* () {
  const timers = yield* KitchenTimerStore;
  const sql = yield* SqlClient.SqlClient;
  const wall = yield* WallTime;
  const count = yield* Publications;
  const changes = Ref.get(count);
  const rows = sql<StoredTimer>`SELECT * FROM ${sql(kitchenTimersTable)} ORDER BY id`;

  return {
    timers,
    sql,
    rows,
    changes,
    advance: (ms: number) => Ref.update(wall, (now) => now + ms),
    snapshot: Effect.gen(function* () {
      const list = yield* timers.list();

      return { list, rows: yield* rows, changes: yield* changes };
    }),
  };
});
