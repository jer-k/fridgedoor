import {
  Cause,
  Clock,
  Context,
  Effect,
  Fiber,
  Layer,
  Order,
  Random,
  Semaphore,
  type Scope,
} from "effect";

const maxBackoffSeconds = 86_400;

const latestAttemptMillis = Date.parse("9999-12-31T23:59:59.999Z");

export const syncScheduleRetryMillis = 60_000;

interface Attempt {
  readonly id: string;
  readonly at: number;
}

interface Source {
  readonly scheduled: (now: number, limit: number) => Effect.Effect<ReadonlyArray<Attempt> | null>;
  /** Returns the live deadline, which can change after a dispatch reads the schedule. */
  readonly retryAt: (id: string) => number | undefined;
  readonly poll: (id: string, cutoff: string) => Effect.Effect<void>;
}

/** Calendars of one source kind, with attempts ordered by time and then by calendar ID. */
export interface PollSource<E1, E2> {
  readonly name: string;
  readonly scheduled: (limit: number) => Effect.Effect<ReadonlyArray<Attempt>, E1>;
  /** Runs under the calendar's lock and re-checks that the calendar is still due. */
  readonly poll: (id: string, cutoff: string) => Effect.Effect<void, E2>;
}

export interface SyncDriver {
  readonly concurrency: number;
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
        const retries = new Map<string, number>();

        sources.push({
          retryAt: (id) => retries.get(id),
          scheduled: (now, limit) =>
            Effect.gen(function* () {
              const expandedLimit = limit + retries.size;
              const attempts = yield* source.scheduled(expandedLimit);

              if (retries.size > 0) {
                const scheduled = new Set(attempts.map(({ id }) => id));

                for (const [id, retry] of retries) {
                  if (!scheduled.has(id) && (attempts.length < expandedLimit || retry <= now)) {
                    retries.delete(id);
                  }
                }
              }

              return attempts.map(({ id, at }) => ({
                id,
                at: Math.max(at, retries.get(id) ?? at),
              }));
            }).pipe(
              Effect.catch(() =>
                Effect.gen(function* () {
                  for (const [id, retry] of retries) {
                    if (retry <= now) retries.delete(id);
                  }

                  yield* Effect.logWarning(`Could not query ${source.name} schedule`);

                  return null;
                }),
              ),
            ),
          poll: (id, cutoff) =>
            withPermit(id)(source.poll(id, cutoff)).pipe(
              Effect.tap(() =>
                Effect.sync(() => {
                  retries.delete(id);
                }),
              ),
              Effect.catchCause((cause) =>
                Cause.hasInterruptsOnly(cause)
                  ? Effect.interrupt
                  : Effect.gen(function* () {
                      const now = yield* Clock.currentTimeMillis;
                      retries.set(id, now + syncScheduleRetryMillis);
                      yield* Effect.logWarning(`Could not update ${source.name}`);
                    }),
              ),
            ),
        });
      });

    const pollDue = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const cutoff = new Date(now).toISOString();
      const fibers: Array<Fiber.Fiber<void>> = [];
      const vacancies = driver.concurrency - polling.size;

      if (vacancies <= 0) return fibers;

      const candidates: Array<Attempt & { readonly source: Source }> = [];

      for (const source of sources) {
        const attempts = yield* source.scheduled(now, vacancies + polling.size);

        for (const { id, at } of attempts ?? []) {
          if (at <= now) candidates.push({ id, at, source });
        }
      }

      candidates.sort((a, b) => a.at - b.at || Order.String(a.id, b.id));

      for (const { id, at, source } of candidates) {
        if (fibers.length >= vacancies || polling.size >= driver.concurrency) break;

        if (polling.has(id) || (source.retryAt(id) ?? at) > now) continue;

        polling.add(id);

        const fiber = yield* source.poll(id, cutoff).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              polling.delete(id);
            }),
          ),
          Effect.forkScoped,
        );

        fibers.push(fiber);
      }

      return fibers;
    });

    const nextDue = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      let next = Infinity;

      for (const source of sources) {
        const attempts = yield* source.scheduled(now, 1);

        if (attempts === null) {
          next = Math.min(next, now + syncScheduleRetryMillis);
          continue;
        }

        for (const { at } of attempts) next = Math.min(next, Math.max(at, now));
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
 * Polls the oldest effective attempts across sources first. The runtime's shared poll window
 * bounds memory and outbound connections to two scheduled polls on Node and one on Cloudflare.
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
