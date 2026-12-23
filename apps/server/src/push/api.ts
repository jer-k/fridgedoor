import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Conflict } from "@fridgedoor/domain/shared";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { AdminConfiguration } from "../admin/access.ts";
import { dispatchReminders } from "./dispatch.ts";
import { PushProvider } from "./provider.ts";
import { PushStore } from "./store.ts";

export const PushHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "webPush",
  Effect.fn(function* (handlers) {
    const store = yield* PushStore;
    const config = yield* AdminConfiguration;
    const sender = config.mode === "protected" ? yield* PushProvider : null;
    const publicKey = sender?.publicKey ?? null;

    if (sender)
      yield* dispatchReminders(sender).pipe(
        Effect.catchCause(() => Effect.logWarning("Could not check push subscriptions")),
        Effect.andThen(sender.nextPoll),
        Effect.forever,
        Effect.forkScoped,
      );

    return handlers
      .handle("status", ({ payload }) => store.status(payload, publicKey))
      .handle("subscribe", ({ payload }) =>
        payload.publicKey === publicKey
          ? store.subscribe(payload)
          : Effect.fail(new Conflict({ id: "web-push" })),
      )
      .handle("disable", ({ payload }) =>
        store
          .disable(payload.linkId, payload.revision, payload)
          .pipe(Effect.as({ publicKey, revision: null, active: false })),
      )
      .handle("test", ({ payload }) =>
        Effect.gen(function* () {
          if (!sender) return yield* new Conflict({ id: "web-push" });
          const subscription = yield* store.reserveTest(payload, sender.publicKey);

          if (!subscription) return { result: "limited" as const };
          const result = yield* sender.send(subscription, "test", 60);

          if (result === "expired") yield* store.disable(payload.linkId, payload.revision);

          return { result };
        }),
      );
  }),
);
