import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { RewardsStore } from "./store.ts";

export const RewardsHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "rewards",
  Effect.fn(function* (handlers) {
    const store = yield* RewardsStore;

    return handlers
      .handle("list", store.list)
      .handle("create", ({ payload }) => store.create(payload))
      .handle("update", ({ params, payload }) => store.update(params.rewardId, payload))
      .handle("archive", ({ params, payload }) => store.archive(params.rewardId, payload.version))
      .handle("getMember", ({ params }) => store.getMember(params.memberId))
      .handle("setGoal", ({ params, payload }) => store.setGoal(params.memberId, payload))
      .handle("history", ({ query }) => store.history(query.memberId))
      .handle("redeem", ({ payload }) => store.redeem(payload));
  }),
);
