import { Schema } from "effect";

export const DatabaseDialect = Schema.Literals(["sqlite", "pg"]);

export type DatabaseDialect = typeof DatabaseDialect.Type;

export class Health extends Schema.Class<Health, { readonly brand: unique symbol }>("Health")({
  status: Schema.Literal("ok"),
  database: DatabaseDialect,
}) {}

export class DatabaseUnavailable extends Schema.TaggedError<
  DatabaseUnavailable,
  { readonly brand: unique symbol }
>()("DatabaseUnavailable", {}) {}
