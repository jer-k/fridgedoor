import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { DatabaseUnavailable } from "./shared.ts";

export const DatabaseDialect = Schema.Literals(["sqlite", "pg"]);

export type DatabaseDialect = typeof DatabaseDialect.Type;

export class Health extends Schema.Class<Health, { readonly brand: unique symbol }>("Health")({
  status: Schema.Literal("ok"),
  database: DatabaseDialect,
}) {}

export class SystemGroup extends HttpApiGroup.make("system").add(
  HttpApiEndpoint.get("health", "/api/health", {
    success: Health,
    error: DatabaseUnavailable.pipe(HttpApiSchema.status(503)),
  }),
) {}
