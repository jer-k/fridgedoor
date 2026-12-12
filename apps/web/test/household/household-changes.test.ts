import { expect, it } from "@effect/vitest";
import { Clock, Context, Effect, Fiber, Layer, Option, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { Api } from "../../src/services/api.ts";
import { HouseholdChanges } from "../../src/services/household-changes.ts";

it.effect(
  "shares a connection, backs off after short SSE connections and resets after a stable one",
  () =>
    Effect.gen(function* () {
      const attempts: number[] = [];
      const ready = Stream.make(new TextEncoder().encode('data: "ready"\n\n'));

      const http = HttpClient.make((request) =>
        Effect.gen(function* () {
          attempts.push(yield* Clock.currentTimeMillis);

          const events =
            attempts.length === 8
              ? ready.pipe(Stream.concat(Stream.fromEffectDrain(Effect.sleep("30 seconds"))))
              : ready;

          const body = yield* Stream.toReadableStreamEffect(events);

          return HttpClientResponse.fromWeb(
            request,
            new Response(body, { headers: { "content-type": "text/event-stream" } }),
          );
        }),
      ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

      const api = Api.layer.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, http)));

      const services = yield* Layer.build(HouseholdChanges.layer.pipe(Layer.provide(api)));
      const changes = Context.get(services, HouseholdChanges);

      const received: Array<"ready" | "changed"> = [];
      yield* changes.pipe(
        Stream.runForEach((event) =>
          Effect.sync(() => {
            received.push(event);
          }),
        ),
        Effect.forkChild({ startImmediately: true }),
      );

      const other = yield* changes.pipe(
        Stream.runHead,
        Effect.forkChild({ startImmediately: true }),
      );

      expect(yield* Fiber.join(other)).toEqual(Option.some("ready"));
      expect(attempts).toEqual([0]);

      for (const [index, delay] of [1000, 2000, 4000, 8000, 16000, 30000, 30000].entries()) {
        yield* TestClock.adjust(delay - 1);
        expect(attempts).toHaveLength(index + 1);
        yield* TestClock.adjust(1);
        expect(attempts).toHaveLength(index + 2);
      }

      yield* TestClock.adjust(30_999);
      expect(attempts).toEqual([0, 1000, 3000, 7000, 15000, 31000, 61000, 91000]);
      yield* TestClock.adjust(1);
      expect(attempts.at(-1)).toBe(122000);
      expect(received).toEqual(Array.from({ length: 9 }, () => "ready"));
    }),
);
