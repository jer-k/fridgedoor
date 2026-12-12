import { Clock, Context, Duration, Effect, Layer, Stream } from "effect";
import { Api } from "./api.ts";

const initialDelay = 1000;

const maxDelay = 30000;

const stableConnection = Duration.toNanosUnsafe("30 seconds");

export class HouseholdConnection extends Context.Service<
  HouseholdConnection,
  Stream.Stream<"ready" | "changed" | "disconnected">
>()("services/HouseholdConnection") {
  static readonly layer = Layer.effect(
    this,
    Effect.flatMap(Api, (api) =>
      Stream.suspend(() => {
        let delay = initialDelay;

        const connect = Stream.unwrap(
          Effect.gen(function* () {
            const changes = yield* api.events.changes();
            const connectedAt = yield* Clock.monotonicTimeNanos;

            return changes.pipe(
              Stream.ignore,
              Stream.concat(
                Stream.fromEffectDrain(
                  Effect.gen(function* () {
                    const disconnectedAt = yield* Clock.monotonicTimeNanos;

                    if (disconnectedAt - connectedAt >= stableConnection) delay = initialDelay;
                  }),
                ),
              ),
            );
          }),
        ).pipe(Stream.ignore);

        const backoff = Stream.fromEffectDrain(
          Effect.suspend(() => {
            const wait = delay;
            delay = Math.min(delay * 2, maxDelay);

            return Effect.sleep(wait);
          }),
        );

        return connect.pipe(
          Stream.concat(Stream.succeed("disconnected" as const)),
          Stream.concat(backoff),
          Stream.forever,
        );
      }).pipe(Stream.share({ capacity: 1, strategy: "sliding", replay: 1 })),
    ),
  );
}

export class HouseholdChanges extends Context.Service<
  HouseholdChanges,
  Stream.Stream<"ready" | "changed">
>()("services/HouseholdChanges") {
  static readonly layer = Layer.effect(
    this,
    Effect.map(
      HouseholdConnection,
      Stream.filter((event) => event !== "disconnected"),
    ),
  ).pipe(Layer.provide(HouseholdConnection.layer));
}
