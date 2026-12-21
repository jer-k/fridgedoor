import { FridgedoorApi } from "@fridgedoor/domain/api";
import { AllowanceResponsePolicy } from "@fridgedoor/domain/allowances";
import { HttpEffect, HttpServerResponse } from "effect/http";
import { Effect, Layer } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { AllowancesStore } from "./store.ts";

const responsePolicy = Layer.succeed(AllowanceResponsePolicy, (response) =>
  HttpEffect.withPreResponseHandler(response, (_request, resolved) =>
    Effect.succeed(HttpServerResponse.setHeader(resolved, "cache-control", "no-store")),
  ),
);

export const AllowancesHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "allowances",
  Effect.fn(function* (handlers) {
    const store = yield* AllowancesStore;

    return handlers
      .handle("list", store.list)
      .handle("review", ({ params }) => store.review(params.memberId))
      .handle("history", ({ query }) => store.history(query.memberId))
      .handle("setWeekly", ({ params, payload }) =>
        store.setWeekly(params.memberId, payload.amountMinor, payload.version),
      )
      .handle("setChore", ({ params, payload }) =>
        store.setChore(params.taskId, payload.amountMinor, payload.version),
      )
      .handle("approve", ({ payload }) => store.approve(payload))
      .handle("markPaid", ({ payload }) => store.markPaid(payload))
      .handle("decline", ({ payload }) => store.decline(payload))
      .handle("clearCredit", ({ payload }) => store.clearCredit(payload))
      .handle("correct", ({ payload }) => store.correct(payload));
  }),
).pipe(Layer.provide(responsePolicy));
