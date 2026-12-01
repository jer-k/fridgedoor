import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, layer } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { ConfigProvider, Effect, Layer, Redacted } from "effect";
import { FetchHttpClient, HttpClient, HttpRouter, HttpServer } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { inspect } from "node:util";
import {
  fakeClientId,
  fakeClientSecret,
  makeFakeGoogle,
  tokenHost,
} from "@fridgedoor/calendar/testing/google";
import { ApiLive } from "../src/api.ts";
import { layerUrl } from "../src/database.ts";
import { LoopbackError, connectWithLoopback } from "../src/google-loopback.ts";
import { IcsFeedPolicy } from "../src/ics-feed-network.ts";

const fake = makeFakeGoogle();

fake.addCalendar("ada@example.test", { primary: true });

const TestServer = HttpRouter.serve(ApiLive, { disableListenLog: true, disableLogger: true }).pipe(
  Layer.provide(fake.layer),
  Layer.provide(IcsFeedPolicy.layer),
  Layer.provide(
    ConfigProvider.layer(
      ConfigProvider.fromUnknown({
        GOOGLE_CLIENT_ID: fakeClientId,
        GOOGLE_CLIENT_SECRET: Redacted.value(fakeClientSecret),
      }),
    ),
  ),
  Layer.provideMerge(layerUrl(":memory:", "google_loopback_calendar_")),
  Layer.provideMerge(NodeHttpServer.layerTest),
);

const browser = (tamper?: (params: URLSearchParams) => void) => (consent: string) =>
  Effect.gen(function* () {
    const params = new URL(consent).searchParams;
    const redirectUri = params.get("redirect_uri") ?? "";

    const code = fake.authorize({
      challenge: params.get("code_challenge") ?? "",
      redirectUri,
    });

    const callback = new URLSearchParams({ code, state: params.get("state") ?? "" });
    tamper?.(callback);

    yield* Effect.promise(() => fetch(`${redirectUri}/favicon.ico`)).pipe(
      Effect.andThen(Effect.promise(() => fetch(`${redirectUri}/?${callback}`))),
      Effect.forkChild,
    );
  });

const helperClient = Effect.gen(function* () {
  const local = yield* HttpClient.HttpClient.pipe(Effect.provide(FetchHttpClient.layer));

  return HttpClient.make((request, url) =>
    url.host === tokenHost ? fake.client.execute(request) : local.execute(request),
  );
});

describe("Google loopback helper", () => {
  layer(TestServer)((it) => {
    it.effect("connects an account through a one-shot 127.0.0.1 redirect", () =>
      Effect.gen(function* () {
        const serverUrl = yield* HttpServer.addressFormattedWith(Effect.succeed);
        const client = yield* helperClient;
        const printed: string[] = [];

        const account = yield* connectWithLoopback({
          serverUrl,
          clientId: fakeClientId,
          clientSecret: fakeClientSecret,
          loginHint: "ada@example.test",
          onAuthorizationUrl: (url) =>
            Effect.sync(() => printed.push(url)).pipe(Effect.andThen(browser()(url))),
        }).pipe(Effect.provideService(HttpClient.HttpClient, client));

        assert.equal(account.email, "ada@example.test");

        const [consent] = printed;
        const params = new URL(consent ?? "").searchParams;
        assert.match(params.get("redirect_uri") ?? "", /^http:\/\/127\.0\.0\.1:\d+$/);
        assert.equal(params.get("code_challenge_method"), "S256");
        assert.equal(params.get("access_type"), "offline");

        const api = yield* HttpApiClient.make(FridgedoorApi);
        assert.deepEqual(yield* api.google.listAccounts(), [account]);

        const redirect = params.get("redirect_uri") ?? "";

        const closed = yield* Effect.tryPromise(() => fetch(`${redirect}/?code=late`)).pipe(
          Effect.flip,
        );

        assert.isDefined(closed);

        const exchange = fake.requests.find(({ body }) =>
          body.includes("grant_type=authorization_code"),
        );

        assert.include(exchange?.body ?? "", "code_verifier=");
        assert.include(exchange?.body ?? "", encodeURIComponent(redirect));

        const output = inspect([printed, account], { depth: 10 });

        for (const secret of fake.secrets()) assert.notInclude(output, secret);
      }),
    );

    it.effect("rejects a redirect whose state does not match", () =>
      Effect.gen(function* () {
        const serverUrl = yield* HttpServer.addressFormattedWith(Effect.succeed);
        const client = yield* helperClient;
        const exchanges = fake.requests.filter(({ path }) => path === "/token").length;

        const failure = yield* connectWithLoopback({
          serverUrl,
          clientId: fakeClientId,
          clientSecret: fakeClientSecret,
          onAuthorizationUrl: browser((params) => params.set("state", "forged")),
        }).pipe(Effect.provideService(HttpClient.HttpClient, client), Effect.flip);

        assert.instanceOf(failure, LoopbackError);
        assert.include(failure.message, "did not match");
        assert.equal(fake.requests.filter(({ path }) => path === "/token").length, exchanges);
      }),
    );
  });
});
