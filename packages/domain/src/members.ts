import { Schema } from "effect";
import { Id, Version } from "./shared.ts";

/** Editable member display name and colour. The display name must be nonempty. */
export const MemberDetails = Schema.Struct({
  name: Schema.String.check(Schema.isNonEmpty()),
  colour: Schema.String,
});

/** Decoded member details for creating or updating a household member. */
export type MemberDetails = typeof MemberDetails.Type;

/** Household member response with identity, display details and current revision token. */
export const Member = Schema.Struct({ id: Id, ...MemberDetails.fields, version: Version });
