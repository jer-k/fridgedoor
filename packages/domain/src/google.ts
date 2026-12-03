import { Schema } from "effect";
import { Id } from "./calendar.ts";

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

/** HTTP 503 when the server has no Google OAuth client, or no redirect URI for the web flow. */
export class GoogleNotConfigured extends Schema.TaggedError<
  GoogleNotConfigured,
  { readonly brand: unique symbol }
>()("GoogleNotConfigured", { message: Schema.String }) {}

/** HTTP 422 when Google rejected a connection or a request, with a diagnostic free of tokens and secrets. */
export class GoogleRequestFailed extends Schema.TaggedError<
  GoogleRequestFailed,
  { readonly brand: unique symbol }
>()("GoogleRequestFailed", { message: Schema.String }) {}
