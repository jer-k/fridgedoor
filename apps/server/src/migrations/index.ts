import type { Effect } from "effect"
import type { SqlClient } from "effect/sql"

/**
 * Every migration, keyed `<id>_<name>`. Add new ones at the end and never
 * edit one that has shipped. Each must run on SQLite and Postgres alike.
 */
export const migrations: Record<
  string,
  Effect.Effect<void, unknown, SqlClient.SqlClient>
> = {}
