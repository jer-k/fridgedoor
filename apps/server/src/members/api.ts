import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { MemberStore } from "../members/store.ts";

export const MembersHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "members",
  Effect.fn(function* (handlers) {
    const memberStore = yield* MemberStore;

    return handlers
      .handle("list", () => memberStore.list())
      .handle("get", ({ params }) => memberStore.get(params.memberId))
      .handle("create", ({ payload }) => memberStore.create(payload.id, payload))
      .handle("update", ({ params, payload }) =>
        memberStore.update(params.memberId, payload, payload.version),
      )
      .handle("remove", ({ params, query }) => memberStore.remove(params.memberId, query.version));
  }),
);
