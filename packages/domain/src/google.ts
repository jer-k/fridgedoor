import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { CalendarErrors, GoogleNotConfigured } from "./calendar.ts";
import { Id } from "./shared.ts";

/** Whether Google Calendar is configured on the server, and whether the web redirect flow is available. */
export const GoogleStatus = Schema.Struct({
  enabled: Schema.Boolean,
  webFlow: Schema.Boolean,
});

/** A connected Google account. Its refresh token is stored on the server and never returned. */
export const GoogleAccount = Schema.Struct({
  id: Id,
  email: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  updatedAt: Schema.String,
});

/** Decoded connected Google account. */
export type GoogleAccount = typeof GoogleAccount.Type;

/** A refresh token from the loopback helper. The token is redacted in memory and logs. */
export const ConnectGoogleAccount = Schema.Struct({
  refreshToken: Schema.Redacted(Schema.String.check(Schema.isNonEmpty())),
});

/** A calendar in a connected account's Google calendar list. */
export const GoogleCalendarEntry = Schema.Struct({
  id: Schema.String,
  summary: Schema.String,
  timeZone: Schema.NullOr(Schema.String),
  colour: Schema.NullOr(Schema.String),
  accessRole: Schema.NullOr(Schema.String),
  primary: Schema.Boolean,
  secondary: Schema.Boolean,
});

/** Options for starting the web redirect flow. */
export const StartGoogleAuthorization = Schema.Struct({
  loginHint: Schema.optionalKey(Schema.String),
});

/** The Google consent page to open in the browser. */
export const GoogleAuthorization = Schema.Struct({ authorizationUrl: Schema.String });

/** The query Google sends to the web flow's redirect URI. */
export const GoogleCallbackQuery = Schema.Struct({
  code: Schema.optionalKey(Schema.String),
  state: Schema.optionalKey(Schema.String),
  error: Schema.optionalKey(Schema.String),
});

/** HTTP 422 when Google rejected a connection or a request, with a diagnostic free of tokens and secrets. */
export class GoogleRequestFailed extends Schema.TaggedError<
  GoogleRequestFailed,
  { readonly brand: unique symbol }
>()("GoogleRequestFailed", { message: Schema.String }) {}

const googleErrors = [
  ...CalendarErrors,
  GoogleRequestFailed.pipe(HttpApiSchema.status(422)),
  GoogleNotConfigured.pipe(HttpApiSchema.status(503)),
] as const;

const accountParams = { accountId: Id };

/**
 * Google account connection and calendar discovery. The API has no authentication, so it must only be reachable by the household.
 * Refresh tokens are accepted but never returned.
 */
export class GoogleGroup extends HttpApiGroup.make("google").add(
  HttpApiEndpoint.get("status", "/api/google", { success: GoogleStatus }),
  HttpApiEndpoint.get("listAccounts", "/api/google/accounts", {
    success: Schema.Array(GoogleAccount),
  }),
  HttpApiEndpoint.post("connect", "/api/google/accounts", {
    payload: ConnectGoogleAccount,
    success: GoogleAccount.pipe(HttpApiSchema.status(201)),
    error: googleErrors,
  }),
  HttpApiEndpoint.delete("disconnect", "/api/google/accounts/:accountId", {
    params: accountParams,
    success: HttpApiSchema.NoContent,
    error: CalendarErrors,
  }),
  HttpApiEndpoint.get("listCalendars", "/api/google/accounts/:accountId/calendars", {
    params: accountParams,
    success: Schema.Array(GoogleCalendarEntry),
    error: googleErrors,
  }),
  HttpApiEndpoint.post("startAuthorization", "/api/google/oauth/start", {
    payload: StartGoogleAuthorization,
    success: GoogleAuthorization,
    error: googleErrors,
  }),
  HttpApiEndpoint.get("completeAuthorization", "/api/google/oauth/callback", {
    query: GoogleCallbackQuery,
    success: Schema.String.pipe(HttpApiSchema.asText({ contentType: "text/plain" })),
    error: googleErrors,
  }).annotate(HttpApi.RedactedNames, { query: ["code", "state", "error"] }),
) {}
