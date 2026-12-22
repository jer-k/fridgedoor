import { assert, describe, layer } from "@effect/vitest";
import { Deferred, Effect, Fiber, Result, Schedule } from "effect";
import type { SqlClient } from "effect/sql";
import { kitchenTimersTable } from "../../src/migrations/kitchen-timers.ts";
import { epoch, kitchenTimerDatabases, timer, timerFixture } from "./kitchen-timers-fixture.ts";

/** Leave the first transaction open until the second writer reaches its lock. */
const overlap = Effect.fnUntraced(function* <A, E, B, F>(
  sql: SqlClient.SqlClient,
  first: Effect.Effect<A, E>,
  second: Effect.Effect<B, F>,
  whileBlocked = Effect.void,
) {
  const pg = sql.onDialectOrElse({ pg: () => true, orElse: () => false });
  const ready = yield* Deferred.make<number>();
  const release = yield* Deferred.make<void>();

  const holder = yield* sql
    .withTransaction(
      Effect.gen(function* () {
        const result = yield* first;
        const [connection] = pg ? yield* sql<{ pid: number }>`SELECT pg_backend_pid() AS pid` : [];
        yield* Deferred.succeed(ready, connection?.pid ?? 0);
        yield* Deferred.await(release);

        return result;
      }),
    )
    .pipe(Effect.forkChild);

  const pid = yield* Deferred.await(ready).pipe(Effect.timeout("3 seconds"));
  const contender = yield* second.pipe(Effect.forkChild({ startImmediately: true }));

  if (pg) {
    yield* sql<{ blocked: boolean }>`
      SELECT EXISTS (
        SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock'
        AND ${pid} = ANY(pg_blocking_pids(pid))
      ) AS blocked
    `.pipe(
      Effect.repeat({
        schedule: Schedule.spaced("5 millis"),
        until: ([row]) => row?.blocked === true,
      }),
      Effect.timeout("3 seconds"),
    );
  }

  assert.isUndefined(contender.pollUnsafe());
  yield* whileBlocked;
  yield* Deferred.succeed(release, undefined);

  return [yield* Fiber.join(holder), yield* Fiber.join(contender)] as const;
});

describe.each(kitchenTimerDatabases)(
  "Kitchen timer replays on $dialect",
  ({ dialect, fixtureLayer }) => {
    layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
      it.effect.each(["same request", "different name", "different duration"] as const)(
        "serializes starts with the same ID and %s",
        (race) =>
          Effect.gen(function* () {
            const f = yield* timerFixture;

            const second = {
              ...timer,
              name: race === "different name" ? "Bread" : timer.name,
              durationMs: race === "different duration" ? 3 : timer.durationMs,
            };

            const [first, retry] = yield* overlap(
              f.sql,
              f.timers.start(timer),
              f.timers.start(second).pipe(Effect.result),
              f.advance(1).pipe(
                Effect.andThen(
                  Effect.gen(function* () {
                    assert.equal(yield* f.changes, 0);
                  }),
                ),
              ),
            );

            if (race === "same request" && Result.isSuccess(retry)) {
              assert.deepEqual(retry.success, {
                serverNowMs: epoch + 1,
                timer: { ...first.timer, remainingMs: 1 },
              });
            } else {
              assert.notEqual(race, "same request");
              assert.isTrue(Result.isFailure(retry));

              if (Result.isFailure(retry)) assert.equal(retry.failure._tag, "Conflict");
            }

            assert.deepInclude(first.timer, { deadlineMs: epoch + 2, remainingMs: 2 });
            assert.deepEqual((yield* f.timers.list()).timers, [{ ...first.timer, remainingMs: 1 }]);
            assert.equal(yield* f.changes, 1);
          }),
      );

      it.effect("serializes competing versions and keeps the newest request's replay", () =>
        Effect.gen(function* () {
          const f = yield* timerFixture;
          const { timer: running } = yield* f.timers.start(timer);

          const [pause, cancel] = yield* overlap(
            f.sql,
            f.timers.pause(timer.id, running.version),
            f.timers.cancel(timer.id, running.version).pipe(Effect.flip),
          );

          assert.equal(cancel._tag, "Conflict");
          assert.equal(yield* f.changes, 2);

          yield* f.advance(1);
          const { timer: resumed } = yield* f.timers.resume(timer.id, pause.timer.version);
          yield* f.advance(1);
          const before = yield* f.snapshot;
          const retry = yield* f.timers.resume(timer.id, pause.timer.version);
          assert.deepInclude(retry.timer, {
            version: resumed.version,
            deadlineMs: epoch + 3,
            remainingMs: 1,
          });
          assert.deepEqual(yield* f.timers.start(timer), retry);
          assert.equal(
            (yield* f.timers.pause(timer.id, running.version).pipe(Effect.flip))._tag,
            "Conflict",
          );
          assert.deepEqual(yield* f.snapshot, before);
        }),
      );

      it.effect.each(["pause", "cancel"] as const)(
        "checks expiry after %s waits for the lock",
        (op) =>
          Effect.gen(function* () {
            const f = yield* timerFixture;
            const { timer: running } = yield* f.timers.start(timer);
            const before = yield* f.rows;
            const table = f.sql(kitchenTimersTable);

            const lock = f.sql.onDialectOrElse({
              pg: () => f.sql`FOR UPDATE`,
              orElse: () => f.sql``,
            });

            yield* f.advance(1);

            const [, error] = yield* overlap(
              f.sql,
              f.sql`SELECT id FROM ${table} WHERE id = ${timer.id} ${lock}`,
              (op === "pause"
                ? f.timers.pause(timer.id, running.version).pipe(Effect.asVoid)
                : f.timers.cancel(timer.id, running.version)
              ).pipe(Effect.flip),
              f.advance(1),
            );

            assert.equal(error._tag, "Conflict");
            assert.deepEqual(yield* f.rows, before);
            assert.deepInclude((yield* f.timers.get(timer.id)).timer, {
              version: running.version,
              state: "expired",
              remainingMs: 0,
            });
            assert.equal(yield* f.changes, 1);
            yield* f.timers.dismiss(timer.id, running.version);
            const removed = yield* f.snapshot;
            assert.deepInclude(removed.rows[0], {
              state: "dismissed",
              name: null,
              duration_ms: null,
              deadline_ms: null,
              remaining_ms: null,
            });
            assert.deepEqual(removed.list.timers, []);
            assert.equal(removed.changes, 2);
            yield* f.timers.dismiss(timer.id, running.version);
            assert.equal((yield* f.timers.start(timer).pipe(Effect.flip))._tag, "Conflict");
            assert.deepEqual(yield* f.snapshot, removed);
          }),
      );

      if (dialect === "Postgres") {
        it.effect("samples a new start before waiting on a conflicting table lock", () =>
          Effect.gen(function* () {
            const f = yield* timerFixture;

            const [, started] = yield* overlap(
              f.sql,
              f.sql`LOCK TABLE ${f.sql(kitchenTimersTable)} IN SHARE MODE`,
              f.timers.start(timer),
              f.advance(2),
            );

            assert.deepInclude(started.timer, { state: "expired", deadlineMs: epoch + 2 });
            assert.equal(yield* f.changes, 1);
          }),
        );
      }

      it.effect("derives running time and expiry from the current wall clock", () =>
        Effect.gen(function* () {
          const f = yield* timerFixture;
          const { timer: running } = yield* f.timers.start(timer);
          yield* f.advance(3);
          assert.equal((yield* f.timers.get(timer.id)).timer.state, "expired");
          yield* f.advance(-4);
          assert.deepInclude((yield* f.timers.get(timer.id)).timer, {
            state: "running",
            remainingMs: 3,
          });
          const { timer: paused } = yield* f.timers.pause(timer.id, running.version);
          assert.equal(paused.remainingMs, 3);
          yield* f.advance(100);
          assert.deepEqual((yield* f.timers.get(timer.id)).timer, paused);
          assert.equal(yield* f.changes, 2);
        }),
      );
    });
  },
);
