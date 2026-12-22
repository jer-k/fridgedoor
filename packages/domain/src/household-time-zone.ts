import { TimeZone } from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware, HttpApiSchema } from "effect/http-api";
import { AdminGate } from "./admin.ts";
import { Conflict, DatabaseUnavailable } from "./shared.ts";

/** The configured named zone, or null for device-local behavior, and its independent revision. */
export const HouseholdTimeZone = Schema.Struct({
  timeZone: Schema.NullOr(TimeZone),
  version: Schema.Natural.check(Schema.isLessThanOrEqualTo(2_147_483_647)),
});

/** The saved household time-zone setting. */
export type HouseholdTimeZone = typeof HouseholdTimeZone.Type;

/** HTTP 409 when a new board write supplies a different zone from the current household setting. */
export class HouseholdTimeZoneMismatch extends Schema.TaggedError<
  HouseholdTimeZoneMismatch,
  { readonly brand: unique symbol }
>()("HouseholdTimeZoneMismatch", { timeZone: TimeZone }) {}

/** Applies the household time-zone cache policy to reads, writes and their errors. */
export class HouseholdTimeZoneResponsePolicy extends HttpApiMiddleware.Service<HouseholdTimeZoneResponsePolicy>()(
  "fridgedoor/HouseholdTimeZoneResponsePolicy",
) {}

const unavailable = DatabaseUnavailable.pipe(HttpApiSchema.status(503));

const path = "/api/household/time-zone";

/** Read or replace the setting using its observed version. Pass null to reset it. */
export class HouseholdTimeZoneGroup extends HttpApiGroup.make("householdTimeZone").add(
  HttpApiEndpoint.get("get", path, {
    success: HouseholdTimeZone,
    error: unavailable,
  }).middleware(HouseholdTimeZoneResponsePolicy),
  HttpApiEndpoint.put("update", path, {
    payload: HouseholdTimeZone,
    success: HouseholdTimeZone,
    error: [Conflict.pipe(HttpApiSchema.status(409)), unavailable],
  })
    .middleware(AdminGate)
    .middleware(HouseholdTimeZoneResponsePolicy),
) {}
