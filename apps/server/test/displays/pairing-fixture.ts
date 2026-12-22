import { defaultDisplayDetails } from "@fridgedoor/domain/displays";
import { DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Clock, Context, Effect, Layer, Redacted, Ref } from "effect";
import { SqlClient } from "effect/sql";
import { HouseholdChanges } from "../../src/changes/household-changes.ts";
import { DisplayPairingStore } from "../../src/displays/pairing-store.ts";
import { DisplayStore } from "../../src/displays/store.ts";
import { layerUrl } from "../../src/node/database.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

class Publications extends Context.Service<Publications, Ref.Ref<number>>()(
  "test/PairingChanges",
) {}

class FailRead extends Context.Service<FailRead, Ref.Ref<boolean>>()("test/PairingReadFailure") {}

const counted = Layer.effect(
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

const failRead = Layer.effect(
  DisplayStore,
  Effect.gen(function* () {
    const source = yield* DisplayStore;
    const fail = yield* FailRead;

    return {
      ...source,
      get: (id: string) =>
        Ref.get(fail).pipe(
          Effect.flatMap((broken) =>
            broken ? Effect.fail(new DatabaseUnavailable()) : source.get(id),
          ),
        ),
    };
  }),
).pipe(Layer.provide(DisplayStore.layer));

const stores = (url: string) =>
  DisplayPairingStore.layer.pipe(
    Layer.provideMerge(failRead),
    Layer.provideMerge(counted),
    Layer.provideMerge(Layer.effect(Publications, Ref.make(0))),
    Layer.provideMerge(Layer.effect(FailRead, Ref.make(false))),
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

export const initialTime = 1_800_000_000_000;

export const proof = (n: number, token = "a") => ({
  id: `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  token: Redacted.make(token.repeat(64)),
});

export const display = proof(1);

export const second = proof(2);

export const name = "Kitchen wall";

export const preferences = { ...defaultDisplayDetails, version: 0, launch: "tasks" } as const;

export const fixture = Effect.fnUntraced(function* () {
  const sql = yield* SqlClient.SqlClient;
  const pairing = yield* DisplayPairingStore;
  const displays = yield* DisplayStore;
  const count = yield* Publications;
  const fail = yield* FailRead;
  const wall = yield* Ref.make(initialTime);
  const live = yield* Clock.Clock;

  const clock: Clock.Clock = {
    currentTimeMillisUnsafe: () => Ref.getUnsafe(wall),
    currentTimeMillis: Ref.get(wall),
    currentTimeNanosUnsafe: () => BigInt(Ref.getUnsafe(wall)) * 1_000_000n,
    currentTimeNanos: Effect.map(Ref.get(wall), (ms) => BigInt(ms) * 1_000_000n),
    monotonicTimeNanosUnsafe: () => live.monotonicTimeNanosUnsafe(),
    monotonicTimeNanos: live.monotonicTimeNanos,
    sleep: (duration) => live.sleep(duration),
  };

  return {
    sql,
    pairing: {
      approve: pairing.approve,
      update: pairing.update,
      unlink: pairing.unlink,
      list: pairing.list,
      status: (browser: ReturnType<typeof proof>) => pairing.status(browser),
      disconnect: (input: ReturnType<typeof proof> & { linkId: string }) =>
        pairing.disconnect(input),
    },
    displays,
    publications: Ref.get(count),
    failRead: (broken: boolean) => Ref.set(fail, broken),
    at: (offset: number) => Ref.set(wall, initialTime + offset),
    withClock: Effect.provideService(Clock.Clock, clock),
    start: (browser = display, rotate = false) => pairing.start({ ...browser, rotate }),
    approve: (code: Redacted.Redacted<string>) => pairing.approve({ code, name }),
  };
});
