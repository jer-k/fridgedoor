import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Redacted } from "effect";
import { TestClock } from "effect/testing";
import { createHash } from "node:crypto";
import { inspect } from "node:util";
import {
  GoogleAccessToken,
  GoogleAuthError,
  authorizationUrl,
  exchangeCode,
  googleCalendarScopes,
  makePkce,
  randomUrlToken,
} from "../../src/google-auth.ts";
import { fakeClientId, fakeClientSecret, makeFakeGoogle } from "./fake-google.ts";

const tokenRequests = (fake: ReturnType<typeof makeFakeGoogle>) =>
  fake.requests.filter(({ path }) => path === "/token").length;

const assertSecretFree = (fake: ReturnType<typeof makeFakeGoogle>, ...values: unknown[]) => {
  const rendered = values
    .map((value) => `${String(value)} ${JSON.stringify(value)} ${inspect(value, { depth: 10 })}`)
    .join("\n");

  for (const secret of fake.secrets()) assert.notInclude(rendered, secret);
};

describe("Google credentials", () => {
  it.effect("caches the access token and refreshes once for concurrent callers", () =>
    Effect.gen(function* () {
      const fake = makeFakeGoogle();
      const refreshToken = fake.issueRefreshToken();

      const credentials = yield* GoogleAccessToken.pipe(
        Effect.provide(
          GoogleAccessToken.layerRefreshToken({
            clientId: fakeClientId,
            clientSecret: fakeClientSecret,
            refreshToken,
          }).pipe(Layer.provide(fake.layer)),
        ),
      );

      const [first, second, third] = yield* Effect.all(
        [credentials.get, credentials.get, credentials.get],
        { concurrency: "unbounded" },
      );

      assert.equal(tokenRequests(fake), 1);
      assert.strictEqual(first, second);
      assert.strictEqual(second, third);
      assert.equal(String(first), "<redacted>");
      assert.equal(JSON.stringify({ first }), '{"first":"<redacted>"}');

      const body = fake.requests.find(({ path }) => path === "/token")?.body ?? "";
      assert.include(body, "grant_type=refresh_token");

      yield* TestClock.adjust("58 minutes");
      assert.strictEqual(yield* credentials.get, first);
      assert.equal(tokenRequests(fake), 1);

      yield* TestClock.adjust("1 minute");
      const renewed = yield* credentials.get;
      assert.notStrictEqual(renewed, first);
      assert.equal(tokenRequests(fake), 2);

      yield* credentials.invalidate(first);
      assert.strictEqual(yield* credentials.get, renewed);
      yield* credentials.invalidate(renewed);
      assert.notStrictEqual(yield* credentials.get, renewed);
      assert.equal(tokenRequests(fake), 3);
      assertSecretFree(fake, first, renewed, credentials);
    }),
  );

  it.effect("reports revoked tokens, rejected clients and outages without secrets", () =>
    Effect.gen(function* () {
      const fake = makeFakeGoogle();
      const refreshToken = fake.issueRefreshToken();
      fake.revoke(refreshToken);

      const attempt = (clientSecret: Redacted.Redacted<string>) =>
        GoogleAccessToken.use((credentials) => credentials.get).pipe(
          Effect.provide(
            GoogleAccessToken.layerRefreshToken({
              clientId: fakeClientId,
              clientSecret,
              refreshToken,
            }).pipe(Layer.provide(fake.layer)),
          ),
          Effect.flip,
        );

      const revoked = yield* attempt(fakeClientSecret);
      assert.instanceOf(revoked, GoogleAuthError);
      assert.equal(revoked.kind, "revoked");
      assert.include(revoked.message, "7 days");

      const client = yield* attempt(Redacted.make("wrong-secret"));
      assert.equal(client.kind, "client");

      fake.failNext("/token", { status: 503 });
      const unavailable = yield* attempt(fakeClientSecret);
      assert.equal(unavailable.kind, "unavailable");

      fake.failNext("/token", { status: 0 });
      assert.equal((yield* attempt(fakeClientSecret)).kind, "network");

      assertSecretFree(fake, revoked, client, unavailable, "wrong-secret");
    }),
  );

  it.effect("supplies a static token", () =>
    Effect.gen(function* () {
      const token = Redacted.make("static-token");

      const value = yield* GoogleAccessToken.use((credentials) => credentials.get).pipe(
        Effect.provide(GoogleAccessToken.layerStatic(token)),
      );

      assert.strictEqual(value, token);
    }),
  );
});

describe("Google OAuth helpers", () => {
  it.effect("builds an offline PKCE consent URL", () =>
    Effect.gen(function* () {
      const pkce = yield* makePkce;
      const verifier = Redacted.value(pkce.verifier);

      assert.match(verifier, /^[A-Za-z0-9_-]{43}$/);
      assert.equal(pkce.challenge, createHash("sha256").update(verifier).digest("base64url"));
      assert.notEqual(yield* randomUrlToken(), yield* randomUrlToken());

      const url = new URL(
        authorizationUrl({
          clientId: fakeClientId,
          redirectUri: "http://127.0.0.1:4321",
          scopes: googleCalendarScopes,
          state: "state-value",
          codeChallenge: pkce.challenge,
          loginHint: "ada@example.test",
        }),
      );

      assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
      assert.deepEqual(Object.fromEntries(url.searchParams), {
        client_id: fakeClientId,
        redirect_uri: "http://127.0.0.1:4321",
        response_type: "code",
        scope: googleCalendarScopes.join(" "),
        access_type: "offline",
        prompt: "consent",
        include_granted_scopes: "false",
        state: "state-value",
        code_challenge: pkce.challenge,
        code_challenge_method: "S256",
        login_hint: "ada@example.test",
      });
      assert.notInclude(url.href, verifier);
    }),
  );

  it.effect("exchanges a code with its verifier and checks the granted scopes", () =>
    Effect.gen(function* () {
      const fake = makeFakeGoogle();
      const pkce = yield* makePkce;
      const redirectUri = "http://127.0.0.1:4321";

      const exchange = (code: string, verifier = pkce.verifier) =>
        exchangeCode({
          clientId: fakeClientId,
          clientSecret: fakeClientSecret,
          code: Redacted.make(code),
          codeVerifier: verifier,
          redirectUri,
        }).pipe(Effect.provide(fake.layer));

      const tokens = yield* exchange(fake.authorize({ challenge: pkce.challenge, redirectUri }));
      assert.include(fake.secrets(), Redacted.value(tokens.refreshToken));
      assert.sameMembers([...tokens.scopes], [...googleCalendarScopes]);

      const wrongVerifier = yield* exchange(
        fake.authorize({ challenge: pkce.challenge, redirectUri }),
        Redacted.make("not-the-verifier"),
      ).pipe(Effect.flip);

      assert.equal(wrongVerifier.kind, "code");

      const narrow = yield* exchange(
        fake.authorize({
          challenge: pkce.challenge,
          redirectUri,
          scope: "https://www.googleapis.com/auth/calendar.events",
        }),
      ).pipe(Effect.flip);

      assert.equal(narrow.kind, "scope");
      assertSecretFree(fake, tokens, wrongVerifier, narrow);
    }),
  );
});
