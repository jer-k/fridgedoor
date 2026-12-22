import { Effect } from "effect";
import { SqlClient } from "effect/sql";

export const linksTable = "fridgedoor_display_links";

export const attemptsTable = "fridgedoor_pairing_attempts";

export const migrateDisplayPairing = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`CREATE TABLE ${sql(linksTable)} (
    display_id TEXT NOT NULL PRIMARY KEY,
    token_hash TEXT NOT NULL,
    code_hash TEXT UNIQUE,
    expires_at BIGINT,
    link_id TEXT UNIQUE,
    name TEXT,
    revision INTEGER NOT NULL DEFAULT 0 CHECK (revision BETWEEN 0 AND 2147483647),
    last_seen BIGINT NOT NULL,
    CHECK ((link_id IS NULL AND name IS NULL AND code_hash IS NOT NULL AND expires_at IS NOT NULL)
        OR (link_id IS NOT NULL AND name IS NOT NULL AND code_hash IS NULL AND expires_at IS NULL))
  )`;
  const attempts = sql(attemptsTable);

  yield* sql`CREATE TABLE ${attempts} (
    action TEXT NOT NULL PRIMARY KEY,
    started BIGINT NOT NULL,
    attempts INTEGER NOT NULL
  )`;
  yield* sql`INSERT INTO ${attempts} (action, started, attempts)
    VALUES ('start', 0, 0), ('approve', 0, 0)`;
});
