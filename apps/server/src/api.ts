import { FridgedoorApi } from "@fridgedoor/domain/api";
import { DatabaseUnavailable, Health } from "@fridgedoor/domain/health";
import { Effect, Layer } from "effect";
import { HttpServer } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { SqlClient } from "effect/sql";

import {
  CalDavHandlers,
  CalendarsHandlers,
  EventsHandlers,
  GoogleHandlers,
  MembersHandlers,
} from "./calendar-api.ts";
import { CalDavCalendars } from "./caldav-calendars.ts";
import { GoogleCalendars } from "./google-calendars.ts";
import { Household } from "./household.ts";
import { IcsSubscriptions } from "./ics-subscriptions.ts";
import { SyncScheduler } from "./sync-scheduler.ts";
import { TasksHandlers, TaskViewsHandlers } from "./task-api.ts";
import { TaskStore } from "./tasks/store.ts";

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

export const ApiLive = HttpApiBuilder.layer(FridgedoorApi).pipe(
  Layer.provide([
    SystemHandlers,
    CalendarsHandlers,
    EventsHandlers,
    MembersHandlers,
    GoogleHandlers,
    CalDavHandlers,
    TasksHandlers,
    TaskViewsHandlers,
    HttpServer.layerServices,
  ]),
  Layer.provide([IcsSubscriptions.layer, GoogleCalendars.layer, CalDavCalendars.layer]),
  Layer.provide(SyncScheduler.layer),
  Layer.provide(Household.layer),
  Layer.provide(TaskStore.layer),
);
