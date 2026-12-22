import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { AdminConfiguration } from "./access.ts";
import { AdminStore } from "./store.ts";

export const AdminHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "admin",
  Effect.fn(function* (handlers) {
    const { mode } = yield* AdminConfiguration;
    const store = yield* AdminStore;

    return handlers
      .handle("access", () =>
        Effect.succeed(
          HttpServerResponse.jsonUnsafe({ mode }, { headers: { "cache-control": "no-store" } }),
        ),
      )
      .handle("get", () => store.get)
      .handle("update", ({ payload }) => store.update(payload));
  }),
);
