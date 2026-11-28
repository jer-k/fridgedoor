import { Schema } from "effect";

/** Database identifiers returned by the health endpoint for SQLite and Postgres. */
export const DatabaseDialect = Schema.Literals(["sqlite", "pg"]);

/** Decoded database identifier used by status displays. */
export type DatabaseDialect = typeof DatabaseDialect.Type;

/** Successful health response naming the database dialect after a probe. */
export class Health extends Schema.Class<Health, { readonly brand: unique symbol }>("Health")({
  status: Schema.Literal("ok"),
  database: DatabaseDialect,
}) {}

/** Failure of the health probe, mapped to HTTP 503 by the system group. */
export class DatabaseUnavailable extends Schema.TaggedError<
  DatabaseUnavailable,
  { readonly brand: unique symbol }
>()("DatabaseUnavailable", {}) {}
