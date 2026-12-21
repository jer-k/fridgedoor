import type { DurableObjectStorage } from "@cloudflare/workers-types";
import { Clock, Effect, Semaphore } from "effect";
import {
  syncScheduleRetryMillis,
  type SyncDriver,
  type SyncScheduler,
} from "../feeds/sync-scheduler.ts";

export const runAlarm = (scheduler: Pick<SyncScheduler["Service"], "runStep" | "reschedule">) =>
  scheduler.runStep.pipe(
    Effect.catchDefect(() => Effect.logWarning("Calendar sync alarm step failed")),
    Effect.ensuring(scheduler.reschedule),
  );

export const alarmDriver = (
  storage: Pick<DurableObjectStorage, "deleteAlarm" | "setAlarm">,
): SyncDriver => {
  const gate = Semaphore.makeUnsafe(1);

  return {
    concurrency: 1,
    start: () => Effect.void,
    reschedule: (nextDue) =>
      gate.withPermit(
        Effect.gen(function* () {
          const next = yield* nextDue.pipe(
            Effect.catchDefect(() =>
              Effect.gen(function* () {
                yield* Effect.logWarning("Could not calculate the next calendar sync alarm");
                const now = yield* Clock.currentTimeMillis;

                return now + syncScheduleRetryMillis;
              }),
            ),
          );

          if (next === null) {
            yield* Effect.promise(() => storage.deleteAlarm());

            return;
          }

          const now = yield* Clock.currentTimeMillis;

          yield* Effect.promise(() => storage.setAlarm(next <= now ? now + 1_000 : next));
        }),
      ),
  };
};
