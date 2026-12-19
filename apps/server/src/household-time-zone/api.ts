import { FridgedoorApi } from "@fridgedoor/domain/api";
import { HouseholdTimeZoneResponsePolicy } from "@fridgedoor/domain/household-time-zone";
import { Effect, Layer } from "effect";
import { HttpEffect, HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { HouseholdTimeZoneStore } from "./store.ts";

const noStore = Layer.succeed(HouseholdTimeZoneResponsePolicy, (response) =>
  HttpEffect.withPreResponseHandler(response, (_request, resolved) =>
    Effect.succeed(HttpServerResponse.setHeader(resolved, "cache-control", "no-store")),
  ),
);

export const HouseholdTimeZoneHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "householdTimeZone",
  Effect.fn(function* (handlers) {
    const store = yield* HouseholdTimeZoneStore;

    return handlers
      .handle("get", () => store.get)
      .handle("update", ({ payload }) => store.update(payload));
  }),
).pipe(Layer.provide(noStore));
