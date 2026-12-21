import { assert } from "@effect/vitest";
import { Member as MemberSchema } from "@fridgedoor/domain/members";
import {
  AfterCompletionSchedule,
  OnceSchedule,
  type TaskCompletionGuard,
  type TaskCompletionTarget,
  type TaskDetails,
} from "@fridgedoor/domain/tasks";
import { Clock, Context, Effect, Layer, Ref } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient } from "effect/sql";
import { HouseholdChanges } from "../../src/changes/household-changes.ts";
import { AllowancesStore } from "../../src/allowances/store.ts";
import { MemberStore } from "../../src/members/store.ts";
import {
  taskCompletionsTable,
  taskOnceSlotRevisionsTable,
  taskRecognitionTable,
  taskSlotRevisionsTable,
} from "../../src/migrations/index.ts";
import { layerUrl } from "../../src/node/database.ts";
import { rewardAccountsTable } from "../../src/rewards/migration.ts";
import { TaskReorderHook, TaskStore } from "../../src/tasks/store.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

class PublishedChanges extends Context.Service<PublishedChanges, Ref.Ref<number>>()(
  "test/PublishedChanges",
) {}

const countedChanges = Layer.effect(
  HouseholdChanges,
  Effect.gen(function* () {
    const source = yield* HouseholdChanges;
    const count = yield* PublishedChanges;
    const sql = yield* SqlClient.SqlClient;

    return {
      ...source,
      notify: source.notify.pipe(
        Effect.andThen(sql.afterCommit(Ref.update(count, (value) => value + 1))),
      ),
    };
  }),
);

class WallTime extends Context.Service<WallTime, Ref.Ref<number>>()("test/WallTime") {}

/** Set the wall time the stores read. Sleeps stay live, so the Postgres client's timers still fire. */
export const setTime = Effect.fnUntraced(function* (millis: number) {
  const time = yield* WallTime;
  yield* Ref.set(time, millis);
});

const wallClock = Layer.effect(
  Clock.Clock,
  Effect.gen(function* () {
    const live = yield* Clock.Clock;
    const time = yield* WallTime;

    return {
      currentTimeMillisUnsafe: () => Ref.getUnsafe(time),
      currentTimeMillis: Ref.get(time),
      currentTimeNanosUnsafe: () => BigInt(Ref.getUnsafe(time)) * 1_000_000n,
      currentTimeNanos: Effect.map(Ref.get(time), (millis) => BigInt(millis) * 1_000_000n),
      monotonicTimeNanosUnsafe: () => live.monotonicTimeNanosUnsafe(),
      monotonicTimeNanos: live.monotonicTimeNanos,
      sleep: (duration) => live.sleep(duration),
    } satisfies Clock.Clock;
  }),
).pipe(Layer.provideMerge(Layer.effect(WallTime, Ref.make(0))));

const tasksLayer = (url: string) =>
  Layer.mergeAll(TaskStore.layer, MemberStore.layer, AllowancesStore.layer).pipe(
    Layer.provide(Layer.succeed(TaskReorderHook, { positionChanged: () => Effect.void })),
    Layer.provide(countedChanges),
    Layer.provideMerge(Layer.effect(PublishedChanges, Ref.make(0))),
    Layer.provideMerge(layerUrl(url)),
    Layer.provideMerge(wallClock),
  );

const pg = process.env["TEST_DATABASE_URL"];

/** In-process task stores backed by the same migrated DB layers as the HTTP tests. */
export const completionDatabases = [
  { dialect: "SQLite", fixtureLayer: tasksLayer(":memory:") },
  ...(pg === undefined
    ? []
    : [
        {
          dialect: "Postgres",
          fixtureLayer: Layer.unwrap(Effect.map(isolatedPostgresUrl(pg), tasksLayer)),
        },
      ]),
];

export const taskId = "plants";

export const timeZone = "America/Los_Angeles";

const first = Temporal.PlainDate.from("2026-12-12");

export const modelDate = (day: number) => first.add({ days: day - 1 }).toString();

export const localTime = (day: number) =>
  Temporal.PlainDate.from(modelDate(day)).toZonedDateTime({ timeZone, plainTime: "23:30" })
    .epochMilliseconds;

export const completionFixture = Effect.fnUntraced(function* (
  mode: "shared" | "personal" | "cycle",
) {
  const tasks = yield* TaskStore;
  const members = yield* MemberStore;
  const sql = yield* SqlClient.SqlClient;
  const published = yield* PublishedChanges;

  const ada: typeof MemberSchema.Type = yield* members.create("ada", {
    name: "Ada",
    colour: "blue",
  });

  const sam: typeof MemberSchema.Type = yield* members.create("sam", {
    name: "Sam",
    colour: "green",
  });

  const details = {
    title: "Water the plants",
    assignees: mode === "personal" ? [ada.id] : [ada.id, sam.id],
    partsOfDay: [],
    completion: mode === "shared" ? "any" : "each",
    schedule:
      mode === "cycle"
        ? AfterCompletionSchedule.make({ start: modelDate(1), everyDays: 1 })
        : OnceSchedule.make({}),
    position: 0,
  } satisfies TaskDetails;

  const task = yield* tasks.createTask(taskId, details);
  yield* Ref.set(published, 0);

  const occurrences = tasks.occurrences({
    from: Temporal.Instant.fromEpochMilliseconds(localTime(-1)).toString(),
    to: Temporal.Instant.fromEpochMilliseconds(localTime(5)).toString(),
    timeZone,
  });

  const target = (day = 1, memberId: string | null = ada.id): TaskCompletionTarget => ({
    taskId,
    occurrenceKey: mode === "cycle" ? modelDate(day) : "once",
    partOfDay: null,
    memberId,
  });

  const observe = Effect.fnUntraced(function* (
    target: TaskCompletionTarget,
    operationId = SecureRandom.uuidV4Unsafe(),
  ) {
    const occurrence = (yield* occurrences).find(
      (entry) => entry.occurrenceKey === target.occurrenceKey,
    );

    assert.isDefined(occurrence);
    const actor = target.memberId == null ? null : yield* members.get(target.memberId);

    const slot = occurrence.slots.find(
      (slot) => slot.memberId === (mode === "shared" ? null : actor?.id),
    );

    assert.isDefined(slot);

    return {
      taskVersion: occurrence.taskVersion,
      slotVersion: slot.slotVersion,
      actorVersion: actor?.version ?? null,
      operationId,
    } satisfies TaskCompletionGuard;
  });

  const write = (
    target: TaskCompletionTarget,
    status: "done" | "skipped" | "pending",
    guard?: TaskCompletionGuard,
    expectedPersonalSlot?: string,
  ) =>
    status === "pending"
      ? tasks.undo(target, timeZone, expectedPersonalSlot, guard)
      : tasks.complete({ ...target, status }, timeZone, expectedPersonalSlot, guard);

  const snapshot = Effect.gen(function* () {
    const completions = yield* sql<{
      occurrence_key: string;
      slot: string;
      status: "done" | "skipped";
      at: string;
      local_day: string;
      cycle_finished: number;
      completed_by: string | null;
    }>`SELECT occurrence_key, slot, status, at, local_day, cycle_finished, completed_by
      FROM ${sql(taskCompletionsTable)} WHERE task_id = ${taskId} ORDER BY occurrence_key, slot`;

    const revisions = yield* sql<{
      occurrence_key: string;
      slot: string;
      version: string;
      operation_id: string | null;
      operation_request: string | null;
    }>`SELECT occurrence_key, slot, version, operation_id, operation_request
      FROM ${sql(taskSlotRevisionsTable)} WHERE task_id = ${taskId} ORDER BY occurrence_key, slot`;

    const preparationRevisions = yield* sql`SELECT * FROM ${sql(taskOnceSlotRevisionsTable)}
      WHERE task_id = ${taskId} ORDER BY member_id`;

    const credit = yield* sql<{
      occurrence_key: string;
      member_id: string;
      starred_at: string | null;
      completion_version: string;
      recognition_version: string;
    }>`SELECT occurrence_key, member_id, starred_at, completion_version, recognition_version
      FROM ${sql(taskRecognitionTable)} WHERE task_id = ${taskId} ORDER BY occurrence_key, member_id`;

    const balances = yield* sql`SELECT member_id, balance_version FROM ${sql(rewardAccountsTable)}
      ORDER BY member_id`;

    const localDay = Temporal.Instant.fromEpochMilliseconds(yield* Clock.currentTimeMillis)
      .toZonedDateTimeISO(timeZone)
      .toPlainDate()
      .toString();

    return {
      completions,
      revisions,
      preparationRevisions,
      credit,
      balances,
      localDay,
      occurrences: yield* occurrences,
      members: (yield* members.list()).map((member): typeof MemberSchema.Type => member),
      changes: yield* Ref.get(published),
    };
  });

  return { sql, ada, sam, task, details, target, write, observe, snapshot };
});
