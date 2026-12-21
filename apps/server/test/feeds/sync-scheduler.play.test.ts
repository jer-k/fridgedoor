import { expect, it } from "@effect/vitest";
import { Clock, Deferred, Effect, Exit, Fiber, Queue, Scheduler } from "effect";
import { TestClock } from "effect/testing";
import { conform, init } from "everystate";
import { alarmDriver, runAlarm } from "../../src/cloudflare/sync-driver.ts";
import { SyncScheduler, syncScheduleRetryMillis } from "../../src/feeds/sync-scheduler.ts";
import { NodeSyncScheduler } from "../../src/node/sync-driver.ts";
import { schedulerSpec } from "./sync-scheduler-spec.ts";
import {
  schedulerTrace,
  type SchedulerEvent,
  type SchedulerFrame,
} from "./sync-scheduler-trace.ts";

function alarmStorage(onWrite?: () => void) {
  const history: (number | null)[] = [];
  let current: number | null = null;

  const write = (next: number | null) => {
    current = next;
    history.push(next);
    onWrite?.();

    return Promise.resolve();
  };

  return {
    storage: {
      setAlarm: (time: number | Date) => write(Number(time)),
      deleteAlarm: () => write(null),
    },
    history,
    current: () => current,
    deliver: () => {
      const scheduled = current;
      current = null;

      return scheduled;
    },
  };
}

it.effect(
  "does not retry a calendar that failed after the Node dispatch captured its schedule",
  () =>
    Effect.gen(function* () {
      const release = yield* Deferred.make<void>();
      const first = yield* Deferred.make<void>();
      const polls: string[] = [];
      let failedAt = 0;
      let captured = false;
      let paused = false;
      let called = 0;
      const runtime = new Scheduler.MixedScheduler();

      const scheduling: Scheduler.Scheduler = {
        executionMode: runtime.executionMode,
        makeDispatcher: () => runtime.makeDispatcher(),
        shouldYield: (fiber) => {
          if (!captured || paused) return runtime.shouldYield(fiber);

          paused = true;
          Deferred.doneUnsafe(release, Effect.void);

          return true;
        },
      };

      yield* Effect.gen(function* () {
        const scheduler = yield* SyncScheduler;
        yield* scheduler.register({
          name: "first source",
          scheduled: () =>
            Effect.sync(() => {
              called++;

              if (called === 1) return [{ id: "a", at: 0 }];

              return [
                { id: "b", at: -1 },
                {
                  id: "a",
                  get at() {
                    captured = true;

                    return 0;
                  },
                },
              ];
            }),
          poll: (id) =>
            Effect.gen(function* () {
              if (id === "b") return;

              polls.push(id);
              yield* Deferred.succeed(first, undefined);
              yield* Deferred.await(release);
              failedAt = yield* Clock.currentTimeMillis;

              return yield* Effect.fail("write failed");
            }),
        });

        yield* TestClock.adjust("1 second");
        yield* Deferred.await(first);
        yield* TestClock.adjust("1 second");
        yield* Effect.yieldNow;

        expect(paused).toBe(true);
        expect(polls).toEqual(["a"]);
        expect(failedAt).toBeGreaterThan(0);
        const retryAt = failedAt + syncScheduleRetryMillis;
        yield* TestClock.setTime(retryAt - 1);
        expect(polls).toEqual(["a"]);
        yield* TestClock.setTime(retryAt);
        expect(polls).toEqual(["a", "a"]);
      }).pipe(
        Effect.provide(NodeSyncScheduler),
        Effect.provideService(Scheduler.Scheduler, scheduling),
      );
    }),
);

it.effect("keeps one reservation per calendar across ticks and caps polls across sources", () =>
  Effect.gen(function* () {
    const scheduler = yield* SyncScheduler;
    const release = yield* Deferred.make<void>();
    const starts = yield* Queue.unbounded<string>();
    const active = new Set<string>();
    const started: string[] = [];
    const finished: string[] = [];
    let peak = 0;

    const feed = (name: string, ids: readonly string[]) => ({
      name,
      scheduled: (limit: number) =>
        Effect.sync(() =>
          ids
            .filter((id) => !finished.includes(id))
            .slice(0, limit)
            .map((id) => ({ id, at: 0 })),
        ),
      poll: (id: string) =>
        Effect.gen(function* () {
          started.push(id);
          active.add(id);
          peak = Math.max(peak, active.size);
          yield* Queue.offer(starts, id);
          yield* Deferred.await(release);
          active.delete(id);
          finished.push(id);
        }),
    });

    yield* scheduler.register(
      feed(
        "ICS",
        Array.from({ length: 15 }, (_, i) => String(i)),
      ),
    );
    yield* scheduler.register(feed("CalDAV", ["0", "next", "overflow"]));
    yield* TestClock.adjust("1 second");
    expect(yield* Queue.takeN(starts, 16)).toContain("next");
    yield* TestClock.adjust("2 seconds");
    expect(yield* Queue.size(starts)).toBe(0);
    expect(active.size).toBe(16);

    yield* Deferred.succeed(release, undefined);
    yield* TestClock.adjust("1 second");
    expect(yield* Queue.take(starts)).toBe("overflow");
    expect(peak).toBe(16);
    expect(finished).toHaveLength(17);
    expect(started.filter((id) => id === "0")).toHaveLength(1);
  }).pipe(Effect.provide(NodeSyncScheduler)),
);

it.effect.each(["query", "defect", "step"] as const)(
  "re-arms the real alarm after a %s failure",
  (failure) =>
    Effect.gen(function* () {
      const alarm = alarmStorage();

      const work = Effect.gen(function* () {
        const scheduler = yield* SyncScheduler;
        let reads = 0;
        yield* scheduler.register({
          name: "feed",
          scheduled: () =>
            Effect.suspend(() => {
              reads++;

              if (failure === "query") return Effect.fail("schedule unavailable");

              if (reads === 1 && failure === "step") return Effect.die("step defect");

              return reads === 3 && failure === "defect"
                ? Effect.die("nextDue defect")
                : Effect.succeed([{ id: "a", at: 30_000 }]);
            }),
          poll: () => Effect.die("calendar is not due"),
        });

        yield* runAlarm(scheduler);
        expect(alarm.current()).toBe(failure === "step" ? 30_000 : syncScheduleRetryMillis);
      });

      yield* work.pipe(Effect.provide(SyncScheduler.layer(alarmDriver(alarm.storage))));
    }),
);

it.effect.each([null, 120_000])(
  "serializes an alarm step's stale %s calculation with a committed edit",
  (oldTime) =>
    Effect.gen(function* () {
      const alarm = alarmStorage();

      const work = Effect.gen(function* () {
        const scheduler = yield* SyncScheduler;
        const blocked = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();
        let due = oldTime;
        let reads = 0;
        yield* scheduler.register({
          name: "feed",
          scheduled: () =>
            Effect.gen(function* () {
              const snapshot = due;

              if (++reads === 3) {
                yield* Deferred.succeed(blocked, undefined);
                yield* Deferred.await(release);
              }

              return snapshot === null ? [] : [{ id: "a", at: snapshot }];
            }),
          poll: () => Effect.die("calendar is not due"),
        });

        const step = yield* runAlarm(scheduler).pipe(Effect.forkScoped);
        yield* Deferred.await(blocked);
        due = 0;

        const edit = yield* scheduler.reschedule.pipe(
          Effect.forkScoped({ startImmediately: true }),
        );

        expect(reads).toBe(3);
        yield* Deferred.succeed(release, undefined);
        yield* Fiber.join(step);
        yield* Fiber.join(edit);

        expect(alarm.history).toEqual([oldTime, 1_000]);
      });

      yield* work.pipe(Effect.provide(SyncScheduler.layer(alarmDriver(alarm.storage))));
    }),
);

it.effect("uses the next visible calendar when a retry hides the first schedule row", () =>
  Effect.gen(function* () {
    const alarm = alarmStorage();
    yield* Effect.gen(function* () {
      const scheduler = yield* SyncScheduler;
      const attempts = new Map([["a", 0]]);
      const fetched: string[] = [];

      yield* scheduler.register({
        name: "feed",
        scheduled: (limit) =>
          Effect.sync(() =>
            Array.from(attempts, ([id, at]) => ({ id, at }))
              .sort((a, b) => a.at - b.at)
              .slice(0, limit),
          ),
        poll: (id) =>
          Effect.gen(function* () {
            fetched.push(id);

            if (id === "a") return yield* Effect.fail("write failed");

            attempts.delete(id);
          }),
      });

      yield* runAlarm(scheduler);
      expect(alarm.current()).toBe(syncScheduleRetryMillis);

      attempts.set("b", 20_000);
      yield* scheduler.reschedule;
      expect(alarm.current()).toBe(20_000);

      yield* TestClock.setTime(20_000);
      yield* runAlarm(scheduler);
      expect(fetched).toEqual(["a", "b"]);
      expect(alarm.current()).toBe(syncScheduleRetryMillis);
    }).pipe(Effect.provide(SyncScheduler.layer(alarmDriver(alarm.storage))));
  }),
);

it.effect("dispatches a due calendar from the second source when the first has no work", () =>
  Effect.gen(function* () {
    const alarm = alarmStorage();
    yield* Effect.gen(function* () {
      const scheduler = yield* SyncScheduler;
      const polls: string[] = [];
      let due = 0;
      yield* scheduler.register({
        name: "empty source",
        scheduled: () => Effect.succeed([]),
        poll: () => Effect.die("unexpected poll"),
      });
      yield* scheduler.register({
        name: "second source",
        scheduled: () => Effect.sync(() => [{ id: "c", at: due }]),
        poll: (id) =>
          Effect.sync(() => {
            polls.push(id);
            due = 30_000;
          }),
      });

      yield* runAlarm(scheduler);
      expect(polls).toEqual(["c"]);
      expect(alarm.current()).toBe(30_000);
    }).pipe(Effect.provide(SyncScheduler.layer(alarmDriver(alarm.storage))));
  }),
);

const starvation = (retry: boolean) =>
  Effect.gen(function* () {
    const scheduler = yield* SyncScheduler;
    const first = new Map(Array.from({ length: 16 }, (_, i) => [`first-${i}`, 0]));
    const polls: string[] = [];
    yield* scheduler.register({
      name: "first source",
      scheduled: (limit) =>
        Effect.sync(() =>
          Array.from(first, ([id, at]) => ({ id, at }))
            .sort((a, b) => a.at - b.at)
            .slice(0, limit),
        ),
      poll: (id) =>
        Effect.gen(function* () {
          polls.push(id);

          if (retry) return yield* Effect.fail("write failed");

          const now = yield* Clock.currentTimeMillis;
          first.set(id, now + 1_000);
        }),
    });
    yield* scheduler.register({
      name: "second source",
      scheduled: () => Effect.succeed([{ id: "waiting", at: 0 }]),
      poll: (id) =>
        Effect.sync(() => {
          polls.push(id);
        }),
    });

    return { scheduler, polls };
  });

it.effect.fails("Node gives the second source a turn when the first refills every tick", () =>
  Effect.gen(function* () {
    const { polls } = yield* starvation(false);
    yield* TestClock.adjust("4 seconds");

    expect(polls).toContain("waiting");
  }).pipe(Effect.provide(NodeSyncScheduler)),
);

it.effect.fails(
  "Cloudflare gives the second source a turn when each alarm arrives after retries expire",
  () =>
    Effect.gen(function* () {
      const alarm = alarmStorage();
      yield* Effect.gen(function* () {
        const { scheduler, polls } = yield* starvation(true);
        yield* scheduler.reschedule;

        for (let step = 0; step < 4; step++) {
          yield* TestClock.adjust(syncScheduleRetryMillis);
          yield* runAlarm(scheduler);
        }

        expect(polls).toContain("waiting");
      }).pipe(Effect.provide(SyncScheduler.layer(alarmDriver(alarm.storage))));
    }),
);

it.effect("conforms a Cloudflare run through a committed edit, a failed poll and its retry", () =>
  Effect.gen(function* () {
    yield* Effect.promise(() => init());
    const clock = yield* Clock.Clock;
    const attempts = new Map<string, number>();
    const active = new Set<string>();
    const frames: SchedulerFrame[] = [];

    const record = (event: SchedulerEvent) => {
      frames.push({
        ...event,
        now: clock.currentTimeMillisUnsafe(),
        attempts: new Map(attempts),
        active: [...active],
        alarm: alarm.current(),
      });
    };

    const alarm = alarmStorage(() => record({ event: "alarm-written" }));

    const work = Effect.gen(function* () {
      const scheduler = yield* SyncScheduler;
      let failed = false;
      yield* scheduler.register({
        name: "first source",
        scheduled: (limit) =>
          Effect.sync(() => Array.from(attempts, ([id, at]) => ({ id, at })).slice(0, limit)),
        poll: (id, cutoff) =>
          Effect.gen(function* () {
            const at = attempts.get(id);

            if (at === undefined || at > Date.parse(cutoff)) return;

            active.add(id);
            record({ event: "poll-started", id });

            yield* Effect.suspend(() => {
              if (!failed) {
                failed = true;

                return Effect.fail("write failed");
              }

              attempts.set(id, clock.currentTimeMillisUnsafe() + 1_000);

              return Effect.void;
            }).pipe(
              Effect.onExit((exit) =>
                Effect.sync(() => {
                  active.delete(id);
                  record({ event: "poll-finished", id, failed: Exit.isFailure(exit) });
                }),
              ),
            );
          }),
      });
      yield* scheduler.register({
        name: "second source",
        scheduled: () => Effect.succeed([]),
        poll: () => Effect.die("unexpected poll"),
      });

      record({ event: "initial" });
      yield* scheduler.reschedule;
      expect(alarm.current()).toBeNull();

      yield* scheduler.withPermit("a")(
        Effect.sync(() => {
          attempts.set("a", clock.currentTimeMillisUnsafe());
          record({ event: "committed", id: "a" });
        }).pipe(Effect.andThen(scheduler.reschedule)),
      );

      const fire = Effect.gen(function* () {
        expect(alarm.deliver()).toBe(clock.currentTimeMillisUnsafe());
        record({ event: "alarm-delivered" });
        yield* runAlarm(scheduler);
      });

      yield* TestClock.setTime(1_000);
      record({ event: "clock" });
      yield* fire;

      yield* TestClock.setTime(31_000);
      const retryAt = yield* scheduler.nextDue;
      expect(retryAt).toBe(61_000);

      if (retryAt === null) throw new Error("Expected an observable retry deadline");

      record({ event: "clock", retry: { id: "a", at: retryAt } });
      yield* TestClock.setTime(retryAt);
      record({ event: "clock" });
      yield* fire;
      expect(alarm.current()).toBe(62_000);
    });

    yield* work.pipe(Effect.provide(SyncScheduler.layer(alarmDriver(alarm.storage))));

    const trace = schedulerTrace(frames);
    const spec = schedulerSpec("CloudflareIdle");
    const result = conform({ ...spec, trace, hidden: 8 });
    expect(result.status, JSON.stringify({ trace, result }, null, 2)).toBe("conforms");
    expect(result.matched).toBe(trace.length);

    const retryWrite = trace.findIndex(
      (step) => step.action === "WriteAlarm" && step.state?.["alarm"] === 2,
    );

    expect(retryWrite).toBeGreaterThan(0);

    const corrupted = trace.map((step, index) =>
      index === retryWrite ? { ...step, state: { ...step.state, alarm: 3 } } : step,
    );

    const rejected = conform({ ...spec, trace: corrupted, hidden: 8 });
    expect(rejected.status).toBe("mismatch");
    expect(rejected.line).toBe(retryWrite + 1);
  }),
);
