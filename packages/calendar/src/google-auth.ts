import { Clock, Context, Effect, Layer, Redacted, Result, Schema, Semaphore } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { HttpClient, HttpClientRequest, UrlParams } from "effect/http";
import { googleErrorReasons, sendGoogleRequest } from "./google-http.ts";
import type { GoogleRequestOptions } from "./google-http.ts";

/** Google's OAuth 2.0 token endpoint. */
export const googleTokenUrl = "https://oauth2.googleapis.com/token";

/** Google's OAuth 2.0 consent page. */
export const googleAuthorizationUrl = "https://accounts.google.com/o/oauth2/v2/auth";

/** Scopes for reading and writing events and listing the account's calendars. */
export const googleCalendarScopes: ReadonlyArray<string> = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
];

/**
 * A credential failure with a message that never contains a token, secret or authorization code.
 * `revoked` means the refresh token was revoked or expired and the account must be reconnected.
 */
export class GoogleAuthError extends Schema.TaggedError<
  GoogleAuthError,
  { readonly brand: unique symbol }
>()("GoogleAuthError", {
  kind: Schema.Literals([
    "revoked",
    "client",
    "code",
    "scope",
    "network",
    "timeout",
    "tooLarge",
    "destination",
    "redirect",
    "unavailable",
    "http",
    "response",
  ]),
  message: Schema.String,
}) {}

/** The message for a refresh token that Google no longer accepts. */
export const revokedMessage =
  "Google rejected the refresh token because it was revoked or expired. Reconnect the account. " +
  "OAuth clients in Testing mode issue refresh tokens that expire after 7 days.";

/** Supplies a current Google OAuth access token. Call `invalidate` with a token that Google answered with 401 so the next `get` obtains a new one. */
export class GoogleAccessToken extends Context.Service<
  GoogleAccessToken,
  {
    readonly get: Effect.Effect<Redacted.Redacted<string>, GoogleAuthError>;
    readonly invalidate: (token: Redacted.Redacted<string>) => Effect.Effect<void>;
  }
>()("@fridgedoor/calendar/google/GoogleAccessToken") {
  /** Refresh access tokens from a stored refresh token, caching each until shortly before it expires. */
  static layerRefreshToken(options: GoogleRefreshTokenOptions) {
    return Layer.effect(GoogleAccessToken, makeRefreshTokenProvider(options));
  }

  /** Always supply one access token, for tests or hosts that manage tokens elsewhere. */
  static layerStatic(token: Redacted.Redacted<string>) {
    return Layer.succeed(GoogleAccessToken, {
      get: Effect.succeed(token),
      invalidate: () => Effect.void,
    });
  }
}

/** An OAuth client. Desktop clients issue loopback redirects. Web clients need a registered HTTPS redirect. */
export interface GoogleClientCredentials extends GoogleRequestOptions {
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
  readonly tokenUrl?: string;
}

/** A stored refresh token and its client. The cached access token is refreshed `refreshMarginSeconds` (default 60) before it expires. */
export interface GoogleRefreshTokenOptions extends GoogleClientCredentials {
  readonly refreshToken: Redacted.Redacted<string>;
  readonly refreshMarginSeconds?: number;
}

/** A freshly issued access token and its lifetime. */
export interface GoogleAccessGrant {
  readonly accessToken: Redacted.Redacted<string>;
  readonly expiresInSeconds: number;
  readonly scopes?: ReadonlyArray<string>;
}

const TokenResponse = Schema.Struct({
  access_token: Schema.String,
  expires_in: Schema.Finite,
  refresh_token: Schema.optionalKey(Schema.String),
  scope: Schema.optionalKey(Schema.String),
});

const decodeTokenResponse = Schema.decodeUnknownResult(TokenResponse);

const authError = (kind: GoogleAuthError["kind"], message: string) =>
  new GoogleAuthError({ kind, message });

const tokenRequest = Effect.fn(function* (
  options: GoogleClientCredentials,
  params: ReadonlyArray<readonly [string, string | Redacted.Redacted]>,
  invalidGrant: GoogleAuthError,
) {
  const request = HttpClientRequest.post(options.tokenUrl ?? googleTokenUrl).pipe(
    HttpClientRequest.acceptJson,
    HttpClientRequest.bodyUrlParams(
      UrlParams.make([
        ...params,
        ["client_id", options.clientId],
        ["client_secret", options.clientSecret],
      ]),
    ),
  );

  const response = yield* sendGoogleRequest(request, options, authError);

  if (response.status === 200) {
    const decoded = decodeTokenResponse(response.body);

    if (Result.isSuccess(decoded)) return decoded.success;

    return yield* authError("response", "Google returned an unreadable token response");
  }

  const [reason] = googleErrorReasons(response.body);

  if (reason === "invalid_grant") return yield* invalidGrant;

  if (reason === "invalid_client" || reason === "unauthorized_client") {
    return yield* authError("client", "Google rejected the OAuth client ID or secret");
  }

  if (response.status === 429 || response.status >= 500) {
    return yield* authError(
      "unavailable",
      `Google token endpoint returned HTTP ${response.status}`,
    );
  }

  return yield* authError("http", `Google token endpoint returned HTTP ${response.status}`);
});

/** Exchange a refresh token for a new access token. An `invalid_grant` answer fails with kind `revoked`. */
export const refreshAccessToken = Effect.fn(function* (options: GoogleRefreshTokenOptions) {
  const response = yield* tokenRequest(
    options,
    [
      ["grant_type", "refresh_token"],
      ["refresh_token", options.refreshToken],
    ],
    authError("revoked", revokedMessage),
  );

  return {
    accessToken: Redacted.make(response.access_token),
    expiresInSeconds: response.expires_in,
    ...(response.scope !== undefined && { scopes: response.scope.split(" ") }),
  } satisfies GoogleAccessGrant;
});

/** Build a refresh-token credential. Concurrent callers share one refresh. */
export const makeRefreshTokenProvider = Effect.fn(function* (options: GoogleRefreshTokenOptions) {
  const http = yield* HttpClient.HttpClient;
  const gate = yield* Semaphore.make(1);
  const margin = (options.refreshMarginSeconds ?? 60) * 1000;
  let cached: { readonly token: Redacted.Redacted<string>; readonly expiresAt: number } | undefined;

  const current = Effect.map(Clock.currentTimeMillis, (now) =>
    cached !== undefined && cached.expiresAt - margin > now ? cached.token : undefined,
  );

  const refresh = Effect.gen(function* () {
    const fresh = yield* current;

    if (fresh !== undefined) return fresh;

    const grant = yield* refreshAccessToken(options).pipe(
      Effect.provideService(HttpClient.HttpClient, http),
    );

    const now = yield* Clock.currentTimeMillis;
    cached = { token: grant.accessToken, expiresAt: now + grant.expiresInSeconds * 1000 };

    return grant.accessToken;
  });

  const get = Effect.flatMap(current, (fresh) =>
    fresh === undefined ? gate.withPermit(refresh) : Effect.succeed(fresh),
  );

  const invalidate = (token: Redacted.Redacted<string>) =>
    Effect.sync(() => {
      if (cached?.token === token) cached = undefined;
    });

  return GoogleAccessToken.of({ get, invalidate });
});

/** Parameters of a consent page request. Offline access and a consent prompt are always requested so Google returns a refresh token. */
export interface GoogleAuthorizationRequest {
  readonly clientId: string;
  readonly redirectUri: string;
  readonly scopes: ReadonlyArray<string>;
  readonly state: string;
  readonly codeChallenge: string;
  readonly loginHint?: string;
  readonly authorizationUrl?: string;
}

/** Build the consent page URL for the authorization code flow with PKCE (S256). */
export function authorizationUrl(request: GoogleAuthorizationRequest): string {
  const base = request.authorizationUrl ?? googleAuthorizationUrl;

  const params: Array<readonly [string, string]> = [
    ["client_id", request.clientId],
    ["redirect_uri", request.redirectUri],
    ["response_type", "code"],
    ["scope", request.scopes.join(" ")],
    ["access_type", "offline"],
    ["prompt", "consent"],
    ["include_granted_scopes", "false"],
    ["state", request.state],
    ["code_challenge", request.codeChallenge],
    ["code_challenge_method", "S256"],
  ];

  if (request.loginHint !== undefined) params.push(["login_hint", request.loginHint]);

  return `${base}${base.includes("?") ? "&" : "?"}${UrlParams.toString(params)}`;
}

/** A PKCE verifier, kept secret until the code exchange, and its S256 challenge. */
export interface GooglePkce {
  readonly verifier: Redacted.Redacted<string>;
  readonly challenge: string;
}

const asciiBytes = (text: string) => Uint8Array.from(text, (character) => character.charCodeAt(0));

/** Derive the S256 challenge for a PKCE verifier with WebCrypto. */
export const pkceChallenge = (verifier: Redacted.Redacted<string>) =>
  Effect.gen(function* () {
    const digest = yield* Digest.Digest;
    const hash = yield* digest.digest(Digest.sha256, asciiBytes(Redacted.value(verifier)));

    return Base64Url.encode(hash);
  }).pipe(Effect.provide(Digest.layerWebCrypto));

/** Generate a random URL-safe token from WebCrypto, such as an OAuth `state`. */
export const randomUrlToken = (bytes = 32) =>
  Effect.gen(function* () {
    const random = yield* SecureRandom.SecureRandom;

    return Base64Url.encode(yield* random.randomBytes(bytes));
  }).pipe(Effect.provide(SecureRandom.layerWebCrypto));

/** Generate a 43-character PKCE verifier and its challenge with WebCrypto. */
export const makePkce = Effect.gen(function* () {
  const verifier = Redacted.make(yield* randomUrlToken(32));

  return { verifier, challenge: yield* pkceChallenge(verifier) } satisfies GooglePkce;
});

/** An authorization code to redeem with the verifier and redirect URI used to obtain it. */
export interface GoogleCodeExchange extends GoogleClientCredentials {
  readonly code: Redacted.Redacted<string>;
  readonly codeVerifier: Redacted.Redacted<string>;
  readonly redirectUri: string;
  readonly requiredScopes?: ReadonlyArray<string>;
}

/** The credentials issued for a redeemed authorization code. */
export interface GoogleTokens extends GoogleAccessGrant {
  readonly refreshToken: Redacted.Redacted<string>;
  readonly scopes: ReadonlyArray<string>;
}

/** Redeem an authorization code. Fails with kind `scope` unless every required scope (by default the calendar scopes) was granted. */
export const exchangeCode = Effect.fn(function* (exchange: GoogleCodeExchange) {
  const response = yield* tokenRequest(
    exchange,
    [
      ["grant_type", "authorization_code"],
      ["code", exchange.code],
      ["code_verifier", exchange.codeVerifier],
      ["redirect_uri", exchange.redirectUri],
    ],
    authError("code", "Google rejected the authorization code. Start the connection again."),
  );

  const scopes = response.scope?.split(" ").filter((scope) => scope !== "") ?? [];
  const required = exchange.requiredScopes ?? googleCalendarScopes;

  if (response.scope !== undefined && !required.every((scope) => scopes.includes(scope))) {
    return yield* authError(
      "scope",
      "Google did not grant calendar access. Connect again and allow every requested permission.",
    );
  }

  if (response.refresh_token === undefined) {
    return yield* authError(
      "response",
      "Google did not return a refresh token. Remove the app's access in your Google Account and connect again.",
    );
  }

  return {
    accessToken: Redacted.make(response.access_token),
    expiresInSeconds: response.expires_in,
    refreshToken: Redacted.make(response.refresh_token),
    scopes,
  } satisfies GoogleTokens;
});
