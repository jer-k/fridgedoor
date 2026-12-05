import { Clock, Context, Effect, Fiber, Layer, Random, Semaphore, type Scope } from "effect";

const maxBackoffSeconds = 86_400;

const latestAttemptMillis = Date.parse("9999-12-31T23:59:59.999Z");

const maxConcurrentPolls = 16;

export const syncScheduleRetryMillis = 60_000;

interface Source {
  readonly due: (now: string, limit: number) => Effect.Effect<ReadonlyArray<string>>;
  readonly poll: (id: string, cutoff: string) => Effect.Effect<void>;
  readonly next: Effect.Effect<string | null>;
}

/**
 * Calendars of one source kind that the scheduler polls. `due` lists calendar IDs whose next attempt is at or before `now`.
 * `poll` runs under the calendar's lock and must re-check that the calendar is still due.
 */
export interface PollSource<E1, E2> {
  readonly name: string;
  readonly due: (now: string, limit: number) => Effect.Effect<ReadonlyArray<string>, E1>;
  readonly poll: (id: string, cutoff: string) => Effect.Effect<void, E2>;
  readonly next: Effect.Effect<string | null, E1>;
}

export interface SyncDriver {
  readonly start: (
    dispatch: Effect.Effect<void, never, Scope.Scope>,
  ) => Effect.Effect<void, never, Scope.Scope>;
  readonly reschedule: (nextDue: Effect.Effect<number | null>) => Effect.Effect<void>;
}

const makeScheduler = (driver: SyncDriver) =>
  Effect.gen(function* () {
    const locks = new Map<string, { readonly gate: Semaphore.Semaphore; references: number }>();
    const polling = new Set<string>();
    const sources: Source[] = [];

    const withPermit =
      (id: string) =>
      <A, E, R>(effect: Effect.Effect<A, E, R>) =>
        Effect.acquireUseRelease(
          Effect.sync(() => {
            const lock = locks.get(id) ?? { gate: Semaphore.makeUnsafe(1), references: 0 };
            lock.references++;
            locks.set(id, lock);

            return lock;
          }),
          ({ gate }) => gate.withPermit(effect),
          (lock) =>
            Effect.sync(() => {
              lock.references--;

              if (lock.references === 0) locks.delete(id);
            }),
        );

    const nextAttempt = Effect.fn(function* (
      intervalSeconds: number,
      failures: number,
      minimumSeconds = 0,
    ) {
      const now = yield* Clock.currentTimeMillis;
      const jitter = yield* Random.nextBetween(0.9, 1.1);

      const backoff = Math.min(
        intervalSeconds * 2 ** Math.min(failures, 17) * jitter,
        maxBackoffSeconds,
      );

      const delay = Math.max(backoff, minimumSeconds) * 1000;
      const next = Math.min(now + Math.round(delay), latestAttemptMillis);

      return new Date(next).toISOString();
    });

    const register = <E1, E2>(source: PollSource<E1, E2>) =>
      Effect.sync(() => {
        sources.push({
          next: source.next.pipe(
            Effect.catch(() =>
              Effect.gen(function* () {
                yield* Effect.logWarning(`Could not schedule ${source.name}`);
                const now = yield* Clock.currentTimeMillis;

                return new Date(now + syncScheduleRetryMillis).toISOString();
              }),
            ),
          ),
          due: (now, limit) =>
            source
              .due(now, limit)
              .pipe(
                Effect.catch(() =>
                  Effect.as(Effect.logWarning(`Could not query due ${source.name}`), []),
                ),
              ),
          poll: (id, cutoff) =>
            withPermit(id)(source.poll(id, cutoff)).pipe(
              Effect.catch(() => Effect.logWarning(`Could not update ${source.name}`)),
            ),
        });
      });

    const pollDue = Effect.gen(function* () {
      const now = new Date(yield* Clock.currentTimeMillis).toISOString();
      const fibers: Array<Fiber.Fiber<void>> = [];

      for (const source of sources) {
        if (polling.size >= maxConcurrentPolls) break;

        for (const id of yield* source.due(now, maxConcurrentPolls)) {
          if (polling.size >= maxConcurrentPolls) break;

          if (polling.has(id)) continue;

          polling.add(id);

          const fiber = yield* source.poll(id, now).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                polling.delete(id);
              }),
            ),
            Effect.forkScoped,
          );

          fibers.push(fiber);
        }
      }

      return fibers;
    });

    const nextDue = Effect.gen(function* () {
      let next = Infinity;

      for (const source of sources) {
        const timestamp = yield* source.next;

        if (timestamp !== null) next = Math.min(next, Date.parse(timestamp));
      }

      return Number.isFinite(next) ? next : null;
    });

    const runStep = Effect.scoped(
      pollDue.pipe(Effect.flatMap(Fiber.joinAll), Effect.andThen(nextDue)),
    );

    yield* driver.start(Effect.asVoid(pollDue));

    return {
      withPermit,
      nextAttempt,
      register,
      runStep,
      nextDue,
      reschedule: driver.reschedule(nextDue),
    };
  });

/**
 * Coordinates polling for every registered source with a shared concurrency cap of 16 calendars.
 * Per-calendar locks are created on demand and freed when idle. Attempts use ±10% jitter and
 * doubling backoff after failures. Backoff caps at 24 hours and Retry-After can delay an attempt longer.
 */
export class SyncScheduler extends Context.Service<
  SyncScheduler,
  Effect.Success<ReturnType<typeof makeScheduler>>
>()("@fridgedoor/server/SyncScheduler") {
  static readonly layer = (driver: SyncDriver) =>
    Layer.effect(SyncScheduler, makeScheduler(driver));
}
