import { KitchenTimerList } from "@fridgedoor/domain/kitchen-timers";
import { Clock, Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { KitchenTimersApi } from "../services/api.ts";
import { retryFailedRead } from "./retry-failed-read.ts";

export const monotonicMillis = Clock.monotonicTimeNanos.pipe(
  Effect.map((nanos) => Number(nanos) / 1_000_000),
);

const TimedKitchenTimerList = Schema.Struct({
  ...KitchenTimerList.fields,
  sampledAtMs: Schema.Finite,
  receivedAtMs: Schema.Finite,
});

export type TimedKitchenTimerList = typeof TimedKitchenTimerList.Type;

/** Discard unwatched results so a new dim session cannot replay timers dismissed while awake. */
export class ListKitchenTimers extends Query.Service<ListKitchenTimers>()(
  "kitchen-timers/ListKitchenTimers",
  {
    success: TimedKitchenTimerList,
    error: Schema.Literal("unavailable"),
    staleTime: 0,
    refetchInterval: retryFailedRead,
    idleTimeToLive: 0,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      KitchenTimersApi,
      (api) => () =>
        Effect.gen(function* () {
          const requestedAtMs = yield* monotonicMillis;
          const list = yield* api.kitchenTimers.list().pipe(Effect.timeout("6 seconds"));
          const receivedAtMs = yield* monotonicMillis;

          return { ...list, sampledAtMs: (requestedAtMs + receivedAtMs) / 2, receivedAtMs };
        }).pipe(Effect.mapError(() => "unavailable" as const)),
    ),
  );
}
