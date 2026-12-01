import { assert, it } from "@effect/vitest";
import { Effect, Predicate, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";
import { once } from "node:events";
import { createServer } from "node:http";
import { listCalendars } from "../../src/google-api.ts";
import { GoogleAccessToken, exchangeCode } from "../../src/google-auth.ts";
import { fakeClientId, fakeClientSecret } from "./fake-google.ts";

it.effect("does not follow OAuth or Calendar redirects through FetchHttpClient", () =>
  Effect.gen(function* () {
    const requests: string[] = [];

    const server = yield* Effect.acquireRelease(
      Effect.sync(() =>
        createServer((request, response) => {
          const path = request.url ?? "/";
          requests.push(path);
          request.resume();

          if (path === "/token" || path.startsWith("/users/me/calendarList?")) {
            response.writeHead(path === "/token" ? 307 : 308, { location: "/unapproved" }).end();
          } else {
            response.writeHead(200, { "content-type": "application/json" }).end("{}");
          }
        }),
      ),
      (server) => Effect.sync(() => server.close()),
    );

    yield* Effect.promise(() => once(server.listen(0, "127.0.0.1"), "listening"));
    const address = server.address();

    if (address === null || Predicate.isString(address)) {
      return yield* Effect.die("Expected a TCP listener");
    }

    const base = `http://127.0.0.1:${address.port}`;

    const allowDestination = (url: string) =>
      Effect.succeed(url === `${base}/token` || url === `${base}/users/me/calendarList`);

    const oauth = yield* exchangeCode({
      clientId: fakeClientId,
      clientSecret: fakeClientSecret,
      code: Redacted.make("example-code"),
      codeVerifier: Redacted.make("example-verifier"),
      redirectUri: "http://127.0.0.1:4321",
      tokenUrl: `${base}/token`,
      allowDestination,
    }).pipe(Effect.flip);

    assert.equal(oauth.kind, "redirect");

    const calendar = yield* listCalendars({ apiUrl: base, allowDestination }).pipe(
      Effect.provide(GoogleAccessToken.layerStatic(Redacted.make("example-token"))),
      Effect.flip,
    );

    assert.equal(calendar.kind, "redirect");
    assert.deepEqual(requests, ["/token", "/users/me/calendarList?maxResults=250"]);
  }).pipe(Effect.provide(FetchHttpClient.layer)),
);
