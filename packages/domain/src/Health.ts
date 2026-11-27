import { Schema } from "effect"

export const DatabaseDialect = Schema.Literals(["sqlite", "pg"])
export type DatabaseDialect = typeof DatabaseDialect.Type

export class Health extends Schema.Class<Health>("Health")({
  status: Schema.Literal("ok"),
  database: DatabaseDialect
}) {}

export class DatabaseUnavailable
  extends Schema.TaggedError<DatabaseUnavailable>()("DatabaseUnavailable", {})
{}
