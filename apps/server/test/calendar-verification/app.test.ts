import { NodeHttpServer } from "@effect/platform-node";
import { assert, it } from "@effect/vitest";
import { makeFakeGoogle } from "@fridgedoor/calendar/testing/google";
import { ConfigProvider, Effect, Layer } from "effect";
import { HttpClient } from "effect/http";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { verificationApp } from "./app.ts";

it.effect(
  "serves the private build identity but denies discovery, linking and browser writes",
  () => {
    const fake = makeFakeGoogle();
    const revision = "a".repeat(40);

    const server = verificationApp(revision).pipe(
      Layer.provide([layerUrl(":memory:"), IcsFeedPolicyLive, fake.layer]),
      Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({}))),
      Layer.provideMerge(NodeHttpServer.layerTest),
    );

    return Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const health = yield* client.get("/api/health");
      assert.strictEqual(health.status, 200);
      assert.strictEqual(health.headers["x-fridgedoor-build"], revision);

      for (const url of [
        "/api/google/accounts/sample/calendars",
        "/api/caldav/accounts/sample/calendars",
        "/api/google/oauth/callback?state=sample",
        "/api/admin",
      ]) {
        assert.strictEqual((yield* client.get(url)).status, 403);
      }

      const headers = { "x-fridgedoor-build": revision };
      const refresh = "/api/calendars/sample/refresh";
      const crossOrigin = { ...headers, origin: "https://example.test" };

      assert.strictEqual((yield* client.get("/api/health", { headers: crossOrigin })).status, 403);
      assert.strictEqual((yield* client.post("/api/google/accounts", { headers })).status, 403);
      assert.strictEqual((yield* client.post("/api/calendars", { headers })).status, 403);
      assert.strictEqual((yield* client.del("/api/calendars/sample", { headers })).status, 403);
      assert.strictEqual((yield* client.post(refresh)).status, 403);
      assert.strictEqual((yield* client.post(refresh, { headers: crossOrigin })).status, 403);
      const other = { "x-fridgedoor-build": "b".repeat(40) };
      assert.strictEqual((yield* client.post(refresh, { headers: other })).status, 403);
      assert.strictEqual((yield* client.post(refresh, { headers })).status, 404);
      assert.strictEqual(fake.requests.length, 0);
    }).pipe(Effect.provide(server));
  },
);
