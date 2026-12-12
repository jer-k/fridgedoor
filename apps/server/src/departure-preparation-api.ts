import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { DeparturePreparationStore } from "./departure-preparation.ts";

export const DeparturePreparationHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "departurePreparation",
  Effect.fn(function* (handlers) {
    const store = yield* DeparturePreparationStore;

    return handlers
      .handle("get", ({ params }) =>
        store.get(params).pipe(Effect.catchTag("SqlError", Effect.die)),
      )
      .handle("choices", ({ params, query }) =>
        store.choices(params, query).pipe(Effect.catchTag("SqlError", Effect.die)),
      )
      .handle("list", ({ query }) =>
        store.list(query).pipe(Effect.catchTag("SqlError", Effect.die)),
      )
      .handle("change", ({ params, payload }) =>
        store.change(params, payload).pipe(Effect.catchTag("SqlError", Effect.die)),
      )
      .handle("setCompletion", ({ params, payload }) =>
        store.setCompletion(params, payload).pipe(Effect.catchTag("SqlError", Effect.die)),
      );
  }),
);
