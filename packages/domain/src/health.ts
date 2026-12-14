import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { DatabaseUnavailable } from "./shared.ts";

/** Database identifiers returned by the health endpoint for SQLite and Postgres. */
export const DatabaseDialect = Schema.Literals(["sqlite", "pg"]);

/** Decoded database identifier used by status displays. */
export type DatabaseDialect = typeof DatabaseDialect.Type;

/** Successful health response naming the database dialect after a probe. */
export class Health extends Schema.Class<Health, { readonly brand: unique symbol }>("Health")({
  status: Schema.Literal("ok"),
  database: DatabaseDialect,
}) {}

/** System health endpoint. A failed database probe returns HTTP 503. */
export class SystemGroup extends HttpApiGroup.make("system").add(
  HttpApiEndpoint.get("health", "/api/health", {
    success: Health,
    error: DatabaseUnavailable.pipe(HttpApiSchema.status(503)),
  }),
) {}
