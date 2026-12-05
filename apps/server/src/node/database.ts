import { PgClient } from "@effect/sql-pg";
import { SqliteClient } from "@effect/sql-sqlite-node";
import { Config, Effect, Layer, Redacted } from "effect";
import { type SqlClient, type SqlError } from "effect/sql";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { calendarPrefix, migratedDatabase } from "../database.ts";

/**
 * SQLite file path or `:memory:`. Use a `postgres://` or `postgresql://` URL for Postgres.
 */
export const DatabaseUrl = Config.String("DATABASE_URL").pipe(
  Config.withDefault("./data/fridgedoor.db"),
);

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

/** A migrated database for tests and scripts. */
export const layerUrl = (url: string, prefix = "calendar_") =>
  migratedDatabase(clientLayer(url), prefix);

/** The SqlClient from DATABASE_URL, migrated before anything uses it. */
export const DatabaseLive = Layer.unwrap(
  Effect.gen(function* () {
    const url = yield* DatabaseUrl;
    const prefix = yield* calendarPrefix;

    return layerUrl(url, prefix);
  }),
);
