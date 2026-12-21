import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { AllowancesStore } from "./store.ts";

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
      .handle("correct", ({ payload }) => store.correct(payload));
  }),
);
