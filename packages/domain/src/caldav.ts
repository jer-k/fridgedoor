import { Schema } from "effect";
import { Id } from "./calendar.ts";

/** A built-in iCloud account or a user-supplied CalDAV endpoint. */
export const CalDavKind = Schema.Literals(["icloud", "generic"]);

/** A connected CalDAV account with public fields only. */
export const CalDavAccount = Schema.Struct({
  id: Id,
  kind: CalDavKind,
  baseUrl: Schema.String,
  username: Schema.String,
  createdAt: Schema.String,
  updatedAt: Schema.String,
});

/** Decoded CalDAV account as exposed by the API. */
export type CalDavAccount = typeof CalDavAccount.Type;

/** Connection settings. iCloud takes the preset URL and generic accounts supply their endpoint. */
export const ConnectCalDavAccount = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("icloud"),
    username: Schema.String,
    password: Schema.Redacted(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal("generic"),
    baseUrl: Schema.String,
    username: Schema.String,
    password: Schema.Redacted(Schema.String),
  }),
]);

/** Decoded connection settings with a redacted password. */
export type ConnectCalDavAccount = typeof ConnectCalDavAccount.Type;

/** A discovered calendar that can be linked to fridgedoor. */
export const CalDavCalendar = Schema.Struct({
  href: Id,
  displayName: Schema.String,
  color: Schema.NullOr(Schema.String),
  supportsSyncCollection: Schema.Boolean,
});

/** HTTP 422 for a rejected CalDAV connection or discovery request. */
export class CalDavRequestFailed extends Schema.TaggedError<
  CalDavRequestFailed,
  { readonly brand: unique symbol }
>()("CalDavRequestFailed", { message: Schema.String }) {}
