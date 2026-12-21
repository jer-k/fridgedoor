import { assert, it } from "@effect/vitest";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { SyncScheduler, syncScheduleRetryMillis } from "../../src/feeds/sync-scheduler.ts";

it.effect("runs due polls before reporting the earliest remaining attempt", () =>
  Effect.gen(function* () {
    const scheduler = yield* SyncScheduler;
    let next = 0;
    yield* scheduler.register({
      name: "first feed",
      scheduled: () => Effect.sync(() => [{ id: "first", at: next }]),
      poll: () =>
        Effect.sync(() => {
          next = 60_000;
        }),
    });
    yield* scheduler.register({
      name: "second feed",
      scheduled: () => Effect.succeed([{ id: "second", at: 30_000 }]),
      poll: () => Effect.void,
    });

    assert.strictEqual(yield* scheduler.runStep, 30_000);
    assert.strictEqual(next, 60_000);
  }).pipe(
    Effect.provide(
      SyncScheduler.layer({
        concurrency: 2,
        start: () => Effect.void,
        reschedule: () => Effect.void,
      }),
    ),
  ),
);

it.effect("retries a failed next attempt query in one minute", () =>
  Effect.gen(function* () {
    const scheduler = yield* SyncScheduler;
    yield* TestClock.setTime(120_000);
    yield* scheduler.register({
      name: "unavailable feed",
      scheduled: () => Effect.fail("database unavailable"),
      poll: () => Effect.void,
    });

    assert.strictEqual(yield* scheduler.nextDue, 180_000);
    assert.strictEqual(yield* scheduler.runStep, 180_000);
  }).pipe(
    Effect.provide(
      SyncScheduler.layer({
        concurrency: 2,
        start: () => Effect.void,
        reschedule: () => Effect.void,
      }),
    ),
  ),
);

it.effect("backs off failed writes without delaying other calendars", () =>
  Effect.gen(function* () {
    const scheduler = yield* SyncScheduler;
    let failWrites = true;
    const polls: string[] = [];
    const schedule = new Map(Array.from({ length: 2 }, (_, index) => [`failed-${index}`, 0]));

    yield* scheduler.register({
      name: "feeds",
      scheduled: (limit) =>
        Effect.sync(() =>
          Array.from(schedule, ([id, at]) => ({ id, at }))
            .sort((first, second) => first.at - second.at)
            .slice(0, limit),
        ),
      poll: (id) =>
        Effect.gen(function* () {
          polls.push(id);

          if (id.startsWith("failed-") && failWrites) return yield* Effect.fail("write failed");

          schedule.delete(id);
        }),
    });

    assert.strictEqual(yield* scheduler.runStep, syncScheduleRetryMillis);
    assert.lengthOf(polls, 2);

    yield* TestClock.setTime(syncScheduleRetryMillis - 1);
    schedule.set("healthy", 1);
    assert.strictEqual(yield* scheduler.nextDue, syncScheduleRetryMillis - 1);
    assert.strictEqual(yield* scheduler.runStep, syncScheduleRetryMillis);
    assert.lengthOf(polls, 3);
    assert.strictEqual(polls.at(-1), "healthy");

    failWrites = false;
    yield* TestClock.setTime(syncScheduleRetryMillis);
    assert.isNull(yield* scheduler.runStep);
    assert.lengthOf(polls, 5);

    schedule.set("failed-0", syncScheduleRetryMillis);
    assert.strictEqual(yield* scheduler.nextDue, syncScheduleRetryMillis);
    assert.isNull(yield* scheduler.runStep);
    assert.lengthOf(polls, 6);

    failWrites = true;
    schedule.set("failed-0", syncScheduleRetryMillis);
    assert.strictEqual(yield* scheduler.runStep, 2 * syncScheduleRetryMillis);
    schedule.delete("failed-0");
    assert.isNull(yield* scheduler.nextDue);
    schedule.set("failed-0", syncScheduleRetryMillis);
    assert.strictEqual(yield* scheduler.nextDue, syncScheduleRetryMillis);
  }).pipe(
    Effect.provide(
      SyncScheduler.layer({
        concurrency: 2,
        start: () => Effect.void,
        reschedule: () => Effect.void,
      }),
    ),
  ),
);
