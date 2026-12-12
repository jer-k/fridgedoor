import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { CountdownStore } from "./countdown-store.ts";

export const CountdownsHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "countdowns",
  Effect.fn(function* (handlers) {
    const store = yield* CountdownStore;

    return handlers
      .handle("list", () => store.list())
      .handle("get", ({ params }) => store.get(params.countdownId))
      .handle("create", ({ payload }) => store.create(payload))
      .handle("update", ({ params, payload }) => store.update(params.countdownId, payload))
      .handle("remove", ({ params, query }) => store.remove(params.countdownId, query.version));
  }),
);
