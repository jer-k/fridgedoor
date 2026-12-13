import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { CalendarErrors } from "./calendar.ts";
import { Id } from "./shared.ts";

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

const accountParams = { accountId: Id };

const caldavErrors = [
  ...CalendarErrors,
  CalDavRequestFailed.pipe(HttpApiSchema.status(422)),
] as const;

/** CalDAV account connection and discovery. Passwords are write-only. */
export class CalDavGroup extends HttpApiGroup.make("caldav").add(
  HttpApiEndpoint.get("listAccounts", "/api/caldav/accounts", {
    success: Schema.Array(CalDavAccount),
  }),
  HttpApiEndpoint.post("connect", "/api/caldav/accounts", {
    payload: ConnectCalDavAccount,
    success: CalDavAccount.pipe(HttpApiSchema.status(201)),
    error: caldavErrors,
  }),
  HttpApiEndpoint.delete("disconnect", "/api/caldav/accounts/:accountId", {
    params: accountParams,
    success: HttpApiSchema.NoContent,
    error: CalendarErrors,
  }),
  HttpApiEndpoint.get("listCalendars", "/api/caldav/accounts/:accountId/calendars", {
    params: accountParams,
    success: Schema.Array(CalDavCalendar),
    error: caldavErrors,
  }),
) {}
