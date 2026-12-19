import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { DisplayStore } from "./store.ts";
import { NightScheduleStore } from "./night-schedules.ts";
import { TodayLayoutStore } from "./today-layouts.ts";

export const DisplaysHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "displays",
  Effect.fn(function* (handlers) {
    const store = yield* DisplayStore;
    const night = yield* NightScheduleStore;
    const today = yield* TodayLayoutStore;

    return handlers
      .handle("get", ({ params }) => store.get(params.id))
      .handle("update", ({ params, payload }) => store.update(params.id, payload))
      .handle("getNightSchedule", ({ params }) => night.get(params.id))
      .handle("updateNightSchedule", ({ params, payload }) => night.update(params.id, payload))
      .handle("getTodayLayout", ({ params }) => today.get(params.id))
      .handle("updateTodayLayout", ({ params, payload }) => today.update(params.id, payload));
  }),
);
