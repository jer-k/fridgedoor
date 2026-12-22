import { assert } from "@effect/vitest";
import type { MemberRewards, Reward, RewardRedemption } from "@fridgedoor/domain/rewards";
import { OnceSchedule, type TaskDetails } from "@fridgedoor/domain/tasks";
import { Clock, Context, Effect, Layer, Ref } from "effect";
import { SqlClient } from "effect/sql";
import { inspect } from "node:util";
import { HouseholdCalendarStore } from "../../src/calendars/store.ts";
import { HouseholdChanges } from "../../src/changes/household-changes.ts";
import {
  DeparturePreparationStore,
  PreparationLinksFollowReorders,
} from "../../src/departure-preparation/store.ts";
import { MemberStore } from "../../src/members/store.ts";
import {
  membersTable,
  taskAssigneesTable,
  taskCompletionsTable,
  taskOnceSlotRevisionsTable,
  taskRecognitionTable,
  taskSlotRevisionsTable,
  tasksTable,
} from "../../src/migrations/index.ts";
import { layerUrl } from "../../src/node/database.ts";
import {
  rewardAccountsTable,
  rewardReceiptsTable,
  rewardsTable,
} from "../../src/rewards/migration.ts";
import { RewardsStore } from "../../src/rewards/store.ts";
import { TaskStore } from "../../src/tasks/store.ts";
import { TravelService } from "../../src/travel/service.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

class Publications extends Context.Service<Publications, Ref.Ref<number>>()(
  "test/RewardsPublications",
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

const fixedWallClock = Layer.effect(
  Clock.Clock,
  Effect.gen(function* () {
    const live = yield* Clock.Clock;
    const millis = Date.parse("2026-12-12T07:00:00Z");
    const nanos = BigInt(millis) * 1_000_000n;

    return {
      currentTimeMillisUnsafe: () => millis,
      currentTimeMillis: Effect.succeed(millis),
      currentTimeNanosUnsafe: () => nanos,
      currentTimeNanos: Effect.succeed(nanos),
      monotonicTimeNanosUnsafe: () => live.monotonicTimeNanosUnsafe(),
      monotonicTimeNanos: live.monotonicTimeNanos,
      sleep: (duration) => live.sleep(duration),
    } satisfies Clock.Clock;
  }),
);

const stores = (url: string) =>
  Layer.mergeAll(
    DeparturePreparationStore.layer,
    TravelService.layer,
    MemberStore.layer,
    RewardsStore.layer,
  ).pipe(
    Layer.provideMerge(TaskStore.layer),
    Layer.provide(HouseholdCalendarStore.layer),
    Layer.provide(PreparationLinksFollowReorders),
    Layer.provide(countedChanges),
    Layer.provideMerge(Layer.effect(Publications, Ref.make(0))),
    Layer.provideMerge(layerUrl(url)),
    Layer.provideMerge(fixedWallClock),
  );

const pg = process.env["TEST_DATABASE_URL"];

export const rewardsDatabases = [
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

export const sam = { id: "sam", name: "Sam", colour: "green" };

export const timeZone = "UTC";

export const rewardDraft = { id: "story", name: "Bedtime story", starCost: 1 };

export const requestId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const redemption = (
  account: MemberRewards,
  reward: Reward,
  id: number,
): RewardRedemption => ({
  memberId: account.memberId,
  rewardId: reward.id,
  requestId: requestId(id),
  rewardVersion: reward.version,
  balanceVersion: account.balance.version,
  confirmed: true,
});

export const rewardsFixture = Effect.fnUntraced(function* (taskCount = 1) {
  const tasks = yield* TaskStore;
  const members = yield* MemberStore;
  const rewards = yield* RewardsStore;
  const sql = yield* SqlClient.SqlClient;
  const publications = yield* Publications;
  const changes = Ref.get(publications);

  const first = yield* members.create(ada.id, ada);
  yield* members.create(sam.id, sam);

  const details = {
    title: "Water the plants",
    assignees: [ada.id, sam.id],
    partsOfDay: [],
    completion: "each",
    schedule: OnceSchedule.make({}),
    position: 0,
  } satisfies TaskDetails;

  yield* Effect.forEach(
    Array.from({ length: taskCount }, (_, i) => `plants-${i + 1}`),
    (id) => tasks.createTask(id, details),
  );

  const initialReward = yield* rewards.create(rewardDraft);
  yield* Ref.set(publications, 0);

  const target = (memberId = ada.id, taskId = "plants-1") => ({
    taskId,
    occurrenceKey: "once",
    partOfDay: null,
    memberId,
  });

  const recognition = Effect.fnUntraced(function* (memberId: string, taskId: string) {
    const [credit] = yield* tasks.listRecognition({ memberId, taskId });
    assert.isDefined(credit);

    return credit;
  });

  const earn = Effect.fnUntraced(function* (memberId = ada.id, taskId = "plants-1") {
    yield* tasks.complete({ ...target(memberId, taskId), status: "done" }, timeZone);

    return yield* tasks.setRecognition({
      ...(yield* recognition(memberId, taskId)),
      starred: true,
    });
  });

  const snapshot = Effect.gen(function* () {
    const roster = yield* members.list();
    const accounts = yield* Effect.forEach(roster, ({ id }) => rewards.getMember(id));

    return {
      accounts,
      catalog: yield* rewards.list(),
      tasks: yield* tasks.listTasks(),
      recognition: yield* tasks.listRecognition({}),
      completions: yield* sql<{ task_id: string; slot: string; status: string }>`
        SELECT task_id, slot, status FROM ${sql(taskCompletionsTable)} ORDER BY task_id, slot`,
      history: yield* rewards.history(),
      changes: yield* changes,
    };
  });

  const affectedTables = [
    membersTable,
    tasksTable,
    taskAssigneesTable,
    taskCompletionsTable,
    taskRecognitionTable,
    taskSlotRevisionsTable,
    taskOnceSlotRevisionsTable,
    rewardsTable,
    rewardAccountsTable,
    rewardReceiptsTable,
  ];

  const rows = Effect.gen(function* () {
    const all = yield* Effect.forEach(affectedTables, (table) =>
      sql`SELECT * FROM ${sql(table)}`.pipe(
        Effect.map((entries) =>
          entries.map((row) => inspect(row, { depth: null, sorted: true })).sort(),
        ),
      ),
    );

    return { all, changes: yield* changes };
  });

  return {
    rewards,
    sql,
    memberVersion: first.version,
    initialReward,
    changes,
    target,
    recognition,
    earn,
    snapshot,
    rows,
  };
});
