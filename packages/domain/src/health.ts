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
