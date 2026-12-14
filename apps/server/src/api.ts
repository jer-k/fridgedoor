import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Health } from "@fridgedoor/domain/health";
import { DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Effect, Layer } from "effect";
import { HttpServer, type HttpClient } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { SqlClient } from "effect/sql";

import {
  CalDavHandlers,
  CalendarsHandlers,
  EventsHandlers,
  GoogleHandlers,
  IcsFeedAliasesHandlers,
  MembersHandlers,
} from "./calendar-api.ts";
import type { CalendarStore } from "@fridgedoor/calendar/sql";
import type { CalendarNamespace } from "./database.ts";
import { ChangesHandlers } from "./changes-api.ts";
import type { IcsFeedPolicy } from "./feed-policy.ts";
import type { HouseholdChanges } from "./household-changes.ts";
import { CalDavCalendars } from "./caldav-calendars.ts";
import { CalendarService } from "./calendar-service.ts";
import { CalendarTravel } from "./calendar-travel.ts";
import { CountdownsHandlers } from "./countdown-api.ts";
import { CountdownStore } from "./countdown-store.ts";
import { DeparturePreparationHandlers } from "./departure-preparation-api.ts";
import {
  DeparturePreparationStore,
  PreparationLinksFollowReorders,
} from "./departure-preparation.ts";
import { DinnersHandlers, MealsHandlers } from "./dinner-api.ts";
import { DinnerStore } from "./dinner-store.ts";
import { DisplaysHandlers } from "./display-api.ts";
import { DisplayStore } from "./displays.ts";
import { GoogleCalendars } from "./google-calendars.ts";
import { Household } from "./household.ts";
import { IcsSubscriptions } from "./ics-subscriptions.ts";
import { KitchenTimersHandlers } from "./kitchen-timer-api.ts";
import { KitchenTimerStore } from "./kitchen-timer-store.ts";
import { ListsHandlers, ListTemplatesHandlers } from "./list-api.ts";
import { ListStore } from "./lists/store.ts";
import { NightScheduleStore } from "./night-schedules.ts";
import type { SyncScheduler } from "./sync-scheduler.ts";
import { TaskRecognitionHandlers, TasksHandlers, TaskViewsHandlers } from "./task-api.ts";
import { TaskStore } from "./tasks/store.ts";
import { WeatherHandlers } from "./weather-api.ts";
import { WeatherProvider } from "./weather-provider.ts";
import { Weather } from "./weather.ts";

const SystemHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "system",
  Effect.fn(function* (handlers) {
    const sql = yield* SqlClient.SqlClient;

    const database = sql.onDialectOrElse({
      pg: () => "pg" as const,
      orElse: () => "sqlite" as const,
    });

    return handlers.handle(
      "health",
      Effect.fn("system.health")(function* () {
        yield* sql`SELECT 1`.pipe(Effect.mapError(() => new DatabaseUnavailable()));

        return new Health({ status: "ok", database });
      }),
    );
  }),
);

const routes = HttpApiBuilder.layer(FridgedoorApi).pipe(
  Layer.provide([
    SystemHandlers,
    ChangesHandlers,
    CalendarsHandlers,
    IcsFeedAliasesHandlers,
    EventsHandlers,
    DeparturePreparationHandlers,
    MembersHandlers,
    GoogleHandlers,
    CalDavHandlers,
    TasksHandlers,
    TaskViewsHandlers,
    TaskRecognitionHandlers,
    ListsHandlers,
    ListTemplatesHandlers,
    DinnersHandlers,
    MealsHandlers,
    DisplaysHandlers,
    CountdownsHandlers,
    WeatherHandlers,
    KitchenTimersHandlers,
    HttpServer.layerServices,
  ]),
  Layer.provide(CalendarService.layer),
  Layer.provide([IcsSubscriptions.layer, GoogleCalendars.layer, CalDavCalendars.layer]),
  Layer.provide(DeparturePreparationStore.layer),
  Layer.provide(Household.layer),
  Layer.provide(CalendarTravel.layer),
  Layer.provide(TaskStore.layer),
  Layer.provide(PreparationLinksFollowReorders),
  Layer.provide(ListStore.layer),
  Layer.provide(DinnerStore.layer),
  Layer.provide([DisplayStore.layer, NightScheduleStore.layer]),
  Layer.provide(CountdownStore.layer),
  Layer.provide(Weather.layer),
  Layer.provide(KitchenTimerStore.layer),
);

type ApiPlatform =
  | SqlClient.SqlClient
  | CalendarStore
  | HouseholdChanges
  | CalendarNamespace
  | HttpClient.HttpClient
  | IcsFeedPolicy
  | SyncScheduler;

export function apiLayer<A extends ApiPlatform, E, R, WE = never, WR = never>(
  platform: Layer.Layer<A, E, R>,
  weatherProvider: Layer.Layer<WeatherProvider, WE, WR> = WeatherProvider.disabled,
) {
  return routes.pipe(Layer.provide(weatherProvider), Layer.provideMerge(platform));
}
