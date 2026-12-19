import { FridgedoorApi } from "@fridgedoor/domain/api";
import { ScreensaverCapabilityResponsePolicy } from "@fridgedoor/domain/displays";
import { Effect, Layer } from "effect";
import { HttpEffect, HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { DisplayAppearanceStore } from "./appearance.ts";
import { DisplayStore } from "./store.ts";
import { NightScheduleStore } from "./night-schedules.ts";
import { PrivatePhotosAllowed } from "./private-photos.ts";
import { DisplayScreensaverStore } from "./screensaver.ts";
import { TodayLayoutStore } from "./today-layouts.ts";

const capabilityResponsePolicy = Layer.succeed(ScreensaverCapabilityResponsePolicy, (response) =>
  HttpEffect.withPreResponseHandler(response, (_request, resolved) =>
    Effect.succeed(HttpServerResponse.setHeader(resolved, "cache-control", "no-store")),
  ),
);

export const DisplaysHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "displays",
  Effect.fn(function* (handlers) {
    const store = yield* DisplayStore;
    const night = yield* NightScheduleStore;
    const today = yield* TodayLayoutStore;
    const appearance = yield* DisplayAppearanceStore;
    const screensaver = yield* DisplayScreensaverStore;
    const privatePhotosAllowed = yield* PrivatePhotosAllowed;

    return handlers
      .handle("get", ({ params }) => store.get(params.id))
      .handle("update", ({ params, payload }) => store.update(params.id, payload))
      .handle("getNightSchedule", ({ params }) => night.get(params.id))
      .handle("updateNightSchedule", ({ params, payload }) => night.update(params.id, payload))
      .handle("getTodayLayout", ({ params }) => today.get(params.id))
      .handle("updateTodayLayout", ({ params, payload }) => today.update(params.id, payload))
      .handle("getAppearance", ({ params }) => appearance.get(params.id))
      .handle("updateAppearance", ({ params, payload }) => appearance.update(params.id, payload))
      .handle("getScreensaver", ({ params }) => screensaver.get(params.id))
      .handle("getScreensaverCapability", ({ params }) =>
        Effect.map(screensaver.get(params.id), ({ id, version, enabled }) => ({
          id,
          version,
          enabled,
          privatePhotosAllowed,
        })),
      )
      .handle("updateScreensaver", ({ params, payload }) => screensaver.update(params.id, payload));
  }),
).pipe(Layer.provide(capabilityResponsePolicy));
