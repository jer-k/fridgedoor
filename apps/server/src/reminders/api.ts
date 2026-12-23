import { FridgedoorApi } from "@fridgedoor/domain/api";
import { ReminderResponsePolicy } from "@fridgedoor/domain/reminders";
import { DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Effect, Layer } from "effect";
import { HttpEffect, HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { ReminderService } from "./service.ts";
import { ReminderStore } from "./store.ts";

const responsePolicy = Layer.succeed(ReminderResponsePolicy, (response) =>
  HttpEffect.withPreResponseHandler(response, (_request, resolved) =>
    Effect.succeed(HttpServerResponse.setHeader(resolved, "cache-control", "no-store")),
  ),
);

export const RemindersHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "reminders",
  Effect.fn(function* (handlers) {
    const store = yield* ReminderStore;
    const service = yield* ReminderService;

    return handlers
      .handle("getSettings", ({ params }) => store.getSettings(params.id))
      .handle("updateSettings", ({ params, payload }) => store.updateSettings(params.id, payload))
      .handle("list", ({ params, query }) =>
        query.wakeOnly === "true"
          ? service.list(params.id, query.timeZone, true).pipe(
              Effect.timeout("5 seconds"),
              Effect.catchTag("TimeoutError", () => Effect.fail(new DatabaseUnavailable())),
            )
          : service.list(params.id, query.timeZone),
      )
      .handle("act", ({ params, query, payload }) =>
        service.act(params.id, params.reminderId, query.timeZone, payload),
      );
  }),
).pipe(Layer.provide(responsePolicy));
