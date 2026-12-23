import { CalendarStore, InvalidTablePrefix } from "@fridgedoor/calendar/sql";
import { Config, Context, Effect, Layer } from "effect";
import { Migrator, type SqlClient } from "effect/sql";
import { HouseholdChanges } from "./changes/household-changes.ts";
import { deleteEventSettings } from "./travel/cleanup.ts";
import { migrations } from "./migrations/index.ts";

export class CalendarNamespace extends Context.Service<CalendarNamespace, string>()(
  "@fridgedoor/server/CalendarNamespace",
) {}

export const calendarPrefix = Config.String("CALENDAR_TABLE_PREFIX").pipe(
  Config.withDefault("calendar_"),
);

const runMigrations = Migrator.make({})({
  loader: Migrator.fromRecord(migrations),
  table: "fridgedoor_migrations",
});

const MigrationsLive = Layer.effectDiscard(
  runMigrations.pipe(
    Effect.tap((ran) =>
      Effect.forEach(ran, ([id, name]) => Effect.logInfo(`Ran migration ${id}_${name}`)),
    ),
  ),
);

export const migratedDatabase = <E, R>(
  client: Layer.Layer<SqlClient.SqlClient, E, R>,
  prefix: string,
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      if (prefix === "fridgedoor_") return yield* new InvalidTablePrefix({ prefix });

      const calendarStore = CalendarStore.layerMigrated({
        tablePrefix: prefix,
        onDelete: deleteEventSettings(prefix),
      });

      return Layer.mergeAll(
        MigrationsLive,
        HouseholdChanges.layer.pipe(Layer.provideMerge(calendarStore)),
        Layer.succeed(CalendarNamespace, prefix),
      ).pipe(Layer.provideMerge(client));
    }),
  );
