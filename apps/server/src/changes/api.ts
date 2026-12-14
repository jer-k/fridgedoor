import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { HouseholdChanges } from "./household-changes.ts";

export const ChangesHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "changes",
  Effect.fn(function* (handlers) {
    const { changes } = yield* HouseholdChanges;

    return handlers.handle("stream", () => Effect.succeed(changes));
  }),
);
