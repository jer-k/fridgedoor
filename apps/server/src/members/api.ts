import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Household } from "../calendars/household.ts";

export const MembersHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "members",
  Effect.fn(function* (handlers) {
    const household = yield* Household;

    return handlers
      .handle("list", () => household.listMembers())
      .handle("get", ({ params }) => household.getMember(params.memberId))
      .handle("create", ({ payload }) => household.createMember(payload.id, payload))
      .handle("update", ({ params, payload }) =>
        household.updateMember(params.memberId, payload, payload.version),
      )
      .handle("remove", ({ params, query }) =>
        household.deleteMember(params.memberId, query.version),
      );
  }),
);
