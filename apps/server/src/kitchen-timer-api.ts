import { FridgedoorApi } from "@fridgedoor/domain/api";
import { KitchenTimersResponsePolicy } from "@fridgedoor/domain/kitchen-timers";
import { Effect, Layer } from "effect";
import { HttpEffect, HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { KitchenTimerStore } from "./kitchen-timer-store.ts";

const responsePolicy = Layer.succeed(KitchenTimersResponsePolicy, (response) =>
  HttpEffect.withPreResponseHandler(response, (_request, resolved) =>
    Effect.succeed(HttpServerResponse.setHeader(resolved, "cache-control", "no-store")),
  ),
);

export const KitchenTimersHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "kitchenTimers",
  Effect.fn(function* (handlers) {
    const store = yield* KitchenTimerStore;

    return handlers
      .handle("list", () => store.list())
      .handle("get", ({ params }) => store.get(params.timerId))
      .handle("start", ({ payload }) => store.start(payload))
      .handle("pause", ({ params, payload }) => store.pause(params.timerId, payload.version))
      .handle("resume", ({ params, payload }) => store.resume(params.timerId, payload.version))
      .handle("cancel", ({ params, payload }) => store.cancel(params.timerId, payload.version))
      .handle("dismiss", ({ params, payload }) => store.dismiss(params.timerId, payload.version));
  }),
).pipe(Layer.provide(responsePolicy));
