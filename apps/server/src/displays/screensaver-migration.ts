import { Effect } from "effect";
import { SqlClient } from "effect/sql";

export const displayScreensaversTable = "fridgedoor_display_screensavers";

export const migrateDisplayScreensavers = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`CREATE TABLE ${sql(displayScreensaversTable)} (
    id TEXT NOT NULL PRIMARY KEY,
    version INTEGER NOT NULL CHECK (version BETWEEN 1 AND 2147483647),
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    idle_seconds INTEGER NOT NULL CHECK (idle_seconds BETWEEN 120 AND 3600),
    slide_seconds INTEGER NOT NULL CHECK (slide_seconds BETWEEN 10 AND 120)
  )`;
});
