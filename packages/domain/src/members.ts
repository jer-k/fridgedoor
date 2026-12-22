import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { AdminGate } from "./admin.ts";
import { AllowanceReviewRequired, Conflict, Id, NotFound, Version } from "./shared.ts";

/** Editable member display name and colour. The display name must be nonempty. */
export const MemberDetails = Schema.Struct({
  name: Schema.String.check(Schema.isNonEmpty()),
  colour: Schema.String,
});

/** Decoded member details for creating or updating a household member. */
export type MemberDetails = typeof MemberDetails.Type;

/** Household member response with identity, display details and current revision token. */
export const Member = Schema.Struct({ id: Id, ...MemberDetails.fields, version: Version });

const memberParams = { memberId: Id };

const memberErrors = [
  NotFound.pipe(HttpApiSchema.status(404)),
  Conflict.pipe(HttpApiSchema.status(409)),
] as const;

const precondition = { version: Version };

/** Household member endpoints with version-checked updates and deletion. */
export class MembersGroup extends HttpApiGroup.make("members").add(
  HttpApiEndpoint.get("list", "/api/members", { success: Schema.Array(Member) }),
  HttpApiEndpoint.get("get", "/api/members/:memberId", {
    params: memberParams,
    success: Member,
    error: memberErrors,
  }),
  HttpApiEndpoint.post("create", "/api/members", {
    payload: Schema.Struct({ id: Id, ...MemberDetails.fields }),
    success: Member.pipe(HttpApiSchema.status(201)),
    error: memberErrors,
  }).middleware(AdminGate),
  HttpApiEndpoint.put("update", "/api/members/:memberId", {
    params: memberParams,
    payload: Schema.Struct({ ...MemberDetails.fields, ...precondition }),
    success: Member,
    error: memberErrors,
  }).middleware(AdminGate),
  HttpApiEndpoint.delete("remove", "/api/members/:memberId", {
    params: memberParams,
    query: precondition,
    success: HttpApiSchema.NoContent,
    error: [...memberErrors, AllowanceReviewRequired.pipe(HttpApiSchema.status(409))],
  }).middleware(AdminGate),
) {}
