import { PgClient } from "@effect/sql-pg"
import { SqliteClient } from "@effect/sql-sqlite-node"
import { Config, Effect, Layer, Redacted } from "effect"
import { Migrator, type SqlClient, type SqlError } from "effect/sql"
import { mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { migrations } from "./migrations/index.ts"

/**
 * `DATABASE_URL` picks the database. A `postgres://` or `postgresql://` URL
 * connects to Postgres; anything else is a SQLite file path, `:memory:`
 * included. Code outside this module depends only on `SqlClient`, so it must
 * stay portable across both dialects: reach for `sql.onDialectOrElse` when
 * they genuinely differ.
 */
export const DatabaseUrl = Config.String("DATABASE_URL").pipe(
  Config.withDefault("./data/fridgedoor.db")
)

const isPostgres = (url: string) => /^postgres(ql)?:\/\//.test(url)

export const clientLayer = (
  url: string
): Layer.Layer<SqlClient.SqlClient, SqlError.SqlError> => {
  if (isPostgres(url)) {
    return PgClient.layer({ url: Redacted.make(url) })
  }
  if (url !== ":memory:") {
    mkdirSync(dirname(url), { recursive: true })
  }
  return SqliteClient.layer({ filename: url })
}

const runMigrations = Migrator.make({})({
  loader: Migrator.fromRecord(migrations)
})

const MigrationsLive = Layer.effectDiscard(
  runMigrations.pipe(
    Effect.tap((ran) =>
      Effect.forEach(
        ran,
        ([id, name]) => Effect.logInfo(`Ran migration ${id}_${name}`)
      )
    )
  )
)

/** A migrated database for `url`, for tests and scripts. */
export const layerUrl = (url: string) =>
  MigrationsLive.pipe(Layer.provideMerge(clientLayer(url)))

/** The `SqlClient` from `DATABASE_URL`, migrated before anything uses it. */
export const DatabaseLive = Layer.unwrap(
  Effect.gen(function*() {
    return layerUrl(yield* DatabaseUrl)
  })
)
