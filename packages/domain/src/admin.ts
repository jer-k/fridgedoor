import { Schema } from "effect";
import {
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
  HttpApiSecurity,
} from "effect/http-api";
import { Conflict, DatabaseUnavailable } from "./shared.ts";

/** Public installation mode. Only demo deliberately allows open administration. */
export const AdminAccess = Schema.Struct({
  mode: Schema.Literals(["disabled", "misconfigured", "protected", "demo"]),
  householdPhotos: Schema.optionalKey(Schema.Literal(true)),
});

/** Decoded access mode without any administrator identity or credentials. */
export type AdminAccess = typeof AdminAccess.Type;

const version = Schema.Natural.check(Schema.isLessThanOrEqualTo(2_147_483_647));

const name = Schema.Trimmed.check(Schema.isBetweenLength(1, 100));

/** One household per installation. A name is absent until the first save. */
export const AdminHousehold = Schema.Struct({ name: Schema.NullOr(name), version });

/** Household details and optimistic revision. */
export type AdminHousehold = typeof AdminHousehold.Type;

/** The browser must authenticate with the installation administrator credentials. */
export class AdminRequired extends Schema.TaggedError<
  AdminRequired,
  { readonly brand: unique symbol }
>()("AdminRequired", {}) {}

/** Administration is disabled or the request lacks the deliberate write header. */
export class AdminForbidden extends Schema.TaggedError<
  AdminForbidden,
  { readonly brand: unique symbol }
>()("AdminForbidden", {}) {}

/** Server-side gate for administration and existing household mutations. */
export class AdminGate extends HttpApiMiddleware.Service<AdminGate>()("fridgedoor/AdminGate", {
  security: { basic: HttpApiSecurity.basic },
  error: [
    AdminRequired.pipe(HttpApiSchema.status(401)),
    AdminForbidden.pipe(HttpApiSchema.status(403)),
  ],
}) {}

const unavailable = DatabaseUnavailable.pipe(HttpApiSchema.status(503));

/** Installation capabilities and administrator-only household details. */
export class AdminGroup extends HttpApiGroup.make("admin").add(
  HttpApiEndpoint.get("access", "/api/admin/access", { success: AdminAccess }),
  HttpApiEndpoint.get("get", "/api/admin", {
    success: AdminHousehold,
    error: unavailable,
  }).middleware(AdminGate),
  HttpApiEndpoint.put("update", "/api/admin", {
    payload: Schema.Struct({ name, version }),
    success: AdminHousehold,
    error: [Conflict.pipe(HttpApiSchema.status(409)), unavailable],
  }).middleware(AdminGate),
) {}
