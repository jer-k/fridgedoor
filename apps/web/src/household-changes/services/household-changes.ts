import { Clock, Context, Duration, Effect, Layer, Stream } from "effect";
import { HttpClient, type HttpClientResponse } from "effect/http";
import { changesEndpoint } from "#api/services/api";

const initialDelay = 1000;

const maxDelay = 30000;

const stableConnection = Duration.toNanosUnsafe("30 seconds");

const connectionTimeout = "45 seconds";

/** Watch the raw body so SSE keepalive comments count as activity. */
const watchBody = (
  http: HttpClient.HttpClient,
  onBytes: Effect.Effect<void>,
  onSilence: Effect.Effect<void>,
) =>
  http.pipe(
    HttpClient.transformResponse(
      Effect.map((response): HttpClientResponse.HttpClientResponse =>
        Object.create(response, {
          stream: {
            get: () =>
              response.stream.pipe(
                Stream.filter((bytes) => bytes.byteLength > 0),
                Stream.tap(() => onBytes),
                Stream.timeoutOrElse({
                  duration: connectionTimeout,
                  orElse: () => Stream.fromEffectDrain(onSilence),
                }),
              ),
          },
        }),
      ),
    ),
    HttpClient.withScope,
  );

export class HouseholdConnection extends Context.Service<
  HouseholdConnection,
  Stream.Stream<"ready" | "changed" | "disconnected">
>()("services/HouseholdConnection") {
  static readonly layer = Layer.effect(
    this,
    Effect.flatMap(HttpClient.HttpClient, (http) =>
      Stream.suspend(() => {
        let delay = initialDelay;

        const connect = Stream.fromEffect(
          Effect.gen(function* () {
            let lastByteAt: bigint | undefined;
            let timedOut = false;

            const transport = watchBody(
              http,
              Effect.map(Clock.monotonicTimeNanos, (now) => {
                lastByteAt = now;
              }),
              Effect.sync(() => {
                timedOut = true;
              }),
            );

            const stream = yield* changesEndpoint(transport);
            const changes = yield* stream().pipe(Effect.timeout(connectionTimeout));
            const connectedAt = yield* Clock.monotonicTimeNanos;

            return changes.pipe(
              Stream.ignore,
              Stream.concat(
                Stream.fromEffectDrain(
                  Effect.gen(function* () {
                    const disconnectedAt = yield* Clock.monotonicTimeNanos;

                    const activeUntil = timedOut ? (lastByteAt ?? connectedAt) : disconnectedAt;

                    if (activeUntil - connectedAt >= stableConnection) delay = initialDelay;
                  }),
                ),
              ),
            );
          }),
        ).pipe(Stream.flatten, Stream.scoped, Stream.ignore);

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
