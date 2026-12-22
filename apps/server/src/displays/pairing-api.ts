import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { DisplayPairingStore } from "./pairing-store.ts";

export const DisplayPairingHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "displayPairing",
  Effect.fn(function* (handlers) {
    const store = yield* DisplayPairingStore;

    return handlers
      .handle("start", ({ payload }) => store.start(payload))
      .handle("status", ({ payload }) => store.status(payload))
      .handle("unlink", ({ payload }) => store.disconnect(payload));
  }),
);

export const NamedDisplaysHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "namedDisplays",
  Effect.fn(function* (handlers) {
    const store = yield* DisplayPairingStore;

    return handlers
      .handle("list", () => store.list)
      .handle("approve", ({ payload }) => store.approve(payload))
      .handle("update", ({ payload }) => store.update(payload))
      .handle("unlink", ({ payload }) => store.unlink(payload));
  }),
);
