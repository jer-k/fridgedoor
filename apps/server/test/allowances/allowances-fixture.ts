import { assert } from "@effect/vitest";
import type { AllowanceAccount, AllowanceCandidate } from "@fridgedoor/domain/allowances";
import { OnceSchedule, type TaskDetails } from "@fridgedoor/domain/tasks";
import { Clock, Context, Deferred, Effect, Fiber, Layer, Predicate, Ref, Schedule } from "effect";
import { SqlClient } from "effect/sql";
import { inspect } from "node:util";
import {
  allowanceAccountsTable,
  allowanceChoresTable,
  allowanceEntriesTable,
  allowanceOffersTable,
  allowanceRatesTable,
  allowanceReceiptsTable,
} from "../../src/allowances/migration.ts";
import { AllowancesStore } from "../../src/allowances/store.ts";
import { HouseholdChanges } from "../../src/changes/household-changes.ts";
import { PreparationLinksFollowReorders } from "../../src/departure-preparation/store.ts";
import { HouseholdTimeZoneStore } from "../../src/household-time-zone/store.ts";
import { MemberStore } from "../../src/members/store.ts";
import {
  householdTimeZoneTable,
  membersTable,
  taskAssigneesTable,
  taskCompletionsTable,
  taskRecognitionTable,
  tasksTable,
} from "../../src/migrations/index.ts";
import { layerUrl } from "../../src/node/database.ts";
import { TaskStore } from "../../src/tasks/store.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

class Publications extends Context.Service<Publications, Ref.Ref<number>>()(
  "test/AllowancePublications",
) {}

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

export const initialTime = "2026-10-25T23:59:59Z";

const stores = (url: string) =>
  Layer.mergeAll(
    AllowancesStore.layer,
    HouseholdTimeZoneStore.layer,
    MemberStore.layer,
    TaskStore.layer,
  ).pipe(
    Layer.provide(PreparationLinksFollowReorders),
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

export const ada = { id: "ada", name: "Ada", colour: "blue" };

export const timeZone = "UTC";

export const taskId = (i = 1) => `plants-${i}`;

export const target = (i = 1) => ({
  taskId: taskId(i),
  occurrenceKey: "once",
  partOfDay: null,
  memberId: ada.id,
});

export const taskDetails = {
  title: "Water the plants",
  assignees: [ada.id],
  partsOfDay: [],
  completion: "each",
  schedule: OnceSchedule.make({}),
  position: 0,
} satisfies TaskDetails;

export const confirmation = (n: number) =>
  ({
    requestId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    confirmed: true,
  }) as const;

export const approval = (n: number, ...candidates: ReadonlyArray<AllowanceCandidate>) => ({
  ...confirmation(n),
  memberId: ada.id,
  selections: candidates.map(({ id, version }) => ({ id, version })),
});

export const settlement = (n: number, account: AllowanceAccount) => ({
  ...confirmation(n),
  memberId: account.memberId,
  balanceVersion: account.balanceVersion,
  amountMinor: Math.abs(account.balanceMinor),
});

const observedTables = [
  allowanceAccountsTable,
  allowanceRatesTable,
  allowanceChoresTable,
  allowanceOffersTable,
  allowanceEntriesTable,
  allowanceReceiptsTable,
  householdTimeZoneTable,
  membersTable,
  tasksTable,
  taskAssigneesTable,
  taskCompletionsTable,
  taskRecognitionTable,
];

export const allowanceFixture = Effect.fnUntraced(function* (taskCount = 0) {
  const sql = yield* SqlClient.SqlClient;
  const allowance = yield* AllowancesStore;
  const members = yield* MemberStore;
  const tasks = yield* TaskStore;
  const zones = yield* HouseholdTimeZoneStore;
  const publications = yield* Publications;
  const member = yield* members.create(ada.id, ada);
  const review = allowance.review(ada.id);
  const changes = Ref.get(publications);
  const wall = yield* Ref.make(Date.parse(initialTime));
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

  const withClock = Effect.provideService(Clock.Clock, clock);
  const at = (iso: string) => Ref.set(wall, Date.parse(iso));

  const setBonus = Effect.fnUntraced(function* (i: number, amount: number) {
    const { chores } = yield* allowance.list();
    const rule = chores.find((chore) => chore.taskId === taskId(i));
    assert.isDefined(rule);

    return yield* allowance.setChore(rule.taskId, amount, rule.version);
  });

  for (let i = 1; i <= taskCount; i++) {
    yield* tasks.createTask(taskId(i), taskDetails);
    yield* setBonus(i, i);
  }

  yield* Ref.set(publications, 0);

  const earn = (i = 1) => tasks.complete({ ...target(i), status: "done" }, timeZone);
  const undo = (i = 1) => tasks.undo(target(i), timeZone);

  const candidate = Effect.fnUntraced(function* (i = 1) {
    const { candidates } = yield* review;

    const found = candidates.find(
      ({ source }) => Predicate.isTagged(source, "Chore") && source.taskId === taskId(i),
    );

    assert.isDefined(found);

    return found;
  });

  const rows = Effect.gen(function* () {
    const tables = yield* Effect.forEach(observedTables, (table) =>
      sql`SELECT * FROM ${sql(table)}`.pipe(
        Effect.map((entries) =>
          entries.map((row) => inspect(row, { depth: null, sorted: true })).sort(),
        ),
      ),
    );

    return { tables, changes: yield* changes };
  });

  return {
    sql,
    allowance,
    zones,
    memberVersion: member.version,
    review,
    changes,
    rows,
    withClock,
    at,
    setBonus,
    earn,
    undo,
    candidate,
  };
});

/** Wait for another SQL writer while holding a real successful or rejected store call open. */
export const overlap = Effect.fnUntraced(function* <A, E, R, B, F, S>(
  sql: SqlClient.SqlClient,
  first: Effect.Effect<A, E, R>,
  second: Effect.Effect<B, F, S>,
  whileOpen: Effect.Effect<void> = Effect.void,
) {
  const postgres = sql.onDialectOrElse({ pg: () => true, orElse: () => false });
  const ready = yield* Deferred.make<number>();
  const release = yield* Deferred.make<void>();

  const holder = yield* sql
    .withTransaction(
      Effect.gen(function* () {
        const result = yield* first;

        const [connection] = postgres
          ? yield* sql<{ pid: number }>`SELECT pg_backend_pid() AS pid`
          : [];

        yield* Deferred.succeed(ready, connection?.pid ?? 0);
        yield* Deferred.await(release);

        return result;
      }),
    )
    .pipe(Effect.forkChild);

  const pid = yield* Deferred.await(ready).pipe(Effect.timeout("5 seconds"));
  const contender = yield* second.pipe(Effect.forkChild({ startImmediately: true }));

  yield* Effect.gen(function* () {
    if (postgres) {
      yield* sql<{ blocked: boolean }>`SELECT EXISTS (
        SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock'
          AND ${pid} = ANY(pg_blocking_pids(pid))
      ) AS blocked`.pipe(
        Effect.repeat({
          schedule: Schedule.spaced("10 millis"),
          until: ([row]) => row?.blocked === true || contender.pollUnsafe() !== undefined,
        }),
        Effect.timeout("4 seconds"),
      );
    }

    assert.isUndefined(contender.pollUnsafe());
    yield* whileOpen;
  }).pipe(Effect.ensuring(Deferred.succeed(release, undefined)));

  return [yield* Fiber.join(holder), yield* Fiber.join(contender)] as const;
});
