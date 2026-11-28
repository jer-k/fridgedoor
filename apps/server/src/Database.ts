import { CalendarStore, InvalidTablePrefix } from "@fridgedoor/calendar/sql";
import { PgClient } from "@effect/sql-pg";
import { SqliteClient } from "@effect/sql-sqlite-node";
import { Config, Context, Effect, Layer, Redacted } from "effect";
import { Migrator, type SqlClient, type SqlError } from "effect/sql";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { migrations } from "./migrations/index.ts";

/**
 * `DATABASE_URL` picks the database. A `postgres://` or `postgresql://` URL
 * connects to Postgres; anything else is a SQLite file path, `:memory:`
 * included. Code outside this module depends only on `SqlClient`, so it must
 * stay portable across both dialects: reach for `sql.onDialectOrElse` when
 * they genuinely differ.
 */
export const DatabaseUrl = Config.String("DATABASE_URL").pipe(
  Config.withDefault("./data/fridgedoor.db"),
);

export class CalendarNamespace extends Context.Service<CalendarNamespace, string>()(
  "@fridgedoor/server/CalendarNamespace",
) {}

const isPostgres = (url: string) => /^postgres(ql)?:\/\//.test(url);

export const clientLayer = (url: string): Layer.Layer<SqlClient.SqlClient, SqlError.SqlError> => {
  if (isPostgres(url)) {
    return PgClient.layer({ url: Redacted.make(url) });
  }

  if (url !== ":memory:") {
    mkdirSync(dirname(url), { recursive: true });
  }

  return SqliteClient.layer({ filename: url });
};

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

/** A migrated database for `url`, for tests and scripts. */
export const layerUrl = (url: string, prefix = "calendar_") =>
  Layer.unwrap(
    Effect.gen(function* () {
      if (prefix === "fridgedoor_") return yield* new InvalidTablePrefix({ prefix });

      return Layer.mergeAll(
        MigrationsLive,
        CalendarStore.layerMigrated({ tablePrefix: prefix }),
        Layer.succeed(CalendarNamespace, prefix),
      ).pipe(Layer.provideMerge(clientLayer(url)));
    }),
  );

/** The `SqlClient` from `DATABASE_URL`, migrated before anything uses it. */
export const DatabaseLive = Layer.unwrap(
  Effect.gen(function* () {
    const url = yield* DatabaseUrl;

    const prefix = yield* Config.String("CALENDAR_TABLE_PREFIX").pipe(
      Config.withDefault("calendar_"),
    );

    return layerUrl(url, prefix);
  }),
);
