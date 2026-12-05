import type { DurableObjectStorage } from "@cloudflare/workers-types";
import { Clock, Effect, Semaphore } from "effect";
import type { SyncDriver } from "../sync-scheduler.ts";

export const alarmDriver = (storage: DurableObjectStorage): SyncDriver => {
  const gate = Semaphore.makeUnsafe(1);

  return {
    start: () => Effect.void,
    reschedule: (nextDue) =>
      gate.withPermit(
        Effect.gen(function* () {
          const next = yield* nextDue;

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
