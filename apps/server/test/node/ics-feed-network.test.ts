import { NodeHttpServer } from "@effect/platform-node";
import { assert, it, layer } from "@effect/vitest";
import { fetchIcsFeed } from "@fridgedoor/calendar/sync";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { ConfigProvider, Effect, Layer } from "effect";
import { HttpRouter, HttpServer, HttpServerResponse } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { NetAddress } from "effect/net";
import { IcsFeedPolicy } from "../../src/feeds/feed-policy.ts";
import { NodeApp } from "../../src/node/app.ts";
import { IcsFeedHttpLive, IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { ics, vevent } from "../fake-ics-feed.ts";

const network = (allowedHosts: string) =>
  IcsFeedHttpLive.pipe(
    Layer.provideMerge(IcsFeedPolicyLive),
    Layer.provide(
      ConfigProvider.layer(
        ConfigProvider.fromUnknown({ CALENDAR_ICS_ALLOWED_HOSTS: allowedHosts }),
      ),
    ),
  );

it.effect("rejects invalid hostname and CIDR allowlist entries at startup", () =>
  Effect.gen(function* () {
    for (const entry of [
      "https://lan.example.test",
      "good.example.test,",
      "127.0.0.1/33",
      "::1/129",
    ]) {
      const error = yield* Layer.build(network(entry)).pipe(Effect.flip);
      assert.equal(error._tag, "ConfigError");
    }
  }),
);

it.effect("blocks nonpublic IP literals, including mapped IPv4 addresses", () =>
  Effect.gen(function* () {
    const { checkDestination } = yield* IcsFeedPolicy;

    const blocked = [
      "0.0.0.0",
      "10.1.2.3",
      "100.64.0.1",
      "127.1",
      "169.254.169.254",
      "172.31.0.1",
      "192.168.0.1",
      "224.0.0.1",
      "255.255.255.255",
      "[::]",
      "[::1]",
      "[fc00::1]",
      "[fd00::1]",
      "[fe80::1]",
      "[ff02::1]",
      "[::ffff:10.1.2.3]",
      "[::ffff:100.64.0.1]",
      "[::ffff:127.0.0.1]",
      "[::ffff:169.254.169.254]",
      "[::ffff:0.0.0.0]",
      "[::ffff:255.255.255.255]",
    ];

    for (const address of blocked) {
      const error = yield* checkDestination(`http://${address}/private.ics`).pipe(Effect.flip);
      assert.equal(error.kind, "destination");
      assert.notInclude(error.message, "private.ics");
    }

    yield* checkDestination("http://8.8.8.8/feed.ics");
    yield* checkDestination("http://[2606:4700::1111]/feed.ics");
  }).pipe(Effect.provide(network(""))),
);

it.effect("accepts private destinations from either calendar allowlist", () =>
  Effect.gen(function* () {
    const { checkDestination } = yield* IcsFeedPolicy;
    yield* checkDestination("http://192.168.1.5/calendar");
    yield* checkDestination("http://100.72.4.5/calendar");
    assert.equal(
      (yield* checkDestination("http://192.168.1.6/calendar").pipe(Effect.flip)).kind,
      "destination",
    );
  }).pipe(
    Effect.provide(
      IcsFeedPolicyLive.pipe(
        Layer.provide(
          ConfigProvider.layer(
            ConfigProvider.fromUnknown({
              CALENDAR_ALLOWED_HOSTS: "192.168.1.5",
              CALENDAR_ICS_ALLOWED_HOSTS: "100.72.4.5/32",
            }),
          ),
        ),
      ),
    ),
  ),
);

const feed = ics(vevent("lan-event", "Private network calendar"));

const FeedServer = HttpRouter.serve(
  HttpRouter.add("GET", "/private-feed.ics", HttpServerResponse.text(feed)),
  { disableListenLog: true, disableLogger: true },
).pipe(Layer.provideMerge(NodeHttpServer.layerTest));

layer(FeedServer)((it) => {
  it.effect("reports a provisioned feed as scheduled through the full Node startup path", () =>
    Effect.gen(function* () {
      const { address } = yield* HttpServer.HttpServer;

      if (!NetAddress.isInetAddress(address)) return yield* Effect.die("Expected a TCP listener");

      const aliasId = "bf8f53c2-07c4-4619-b85c-5ea4494c5731";
      const url = `http://127.0.0.1:${address.port}/private-feed.ics`;

      const app = NodeApp.pipe(
        Layer.provideMerge(Layer.fresh(NodeHttpServer.layerTest)),
        Layer.provide(
          ConfigProvider.layer(
            ConfigProvider.fromUnknown({
              DATABASE_URL: ":memory:",
              CALENDAR_ALLOWED_HOSTS: "127.0.0.1",
              FRIDGEDOOR_PRIVATE_ICS_ALIASES_ENABLED: "true",
              FRIDGEDOOR_PRIVATE_ICS_ALIASES: JSON.stringify([
                { id: aliasId, label: "School", url },
              ]),
            }),
          ),
        ),
      );

      yield* Effect.gen(function* () {
        const server = yield* HttpServer.HttpServer;

        const client = yield* HttpApiClient.make(FridgedoorApi, {
          baseUrl: HttpServer.formatAddress(server.address),
        });

        const created = yield* client.icsFeedAliases.subscribe({
          params: { aliasId },
          payload: { ownerId: null, timeZone: "America/Chicago" },
        });

        const saved = yield* client.calendars.get({ params: { calendarId: created.value.id } });
        assert.deepEqual(yield* client.calendars.list(), [saved]);
        assert.isNull(saved.sync?.lastError);
        assert.isString(saved.sync?.lastSyncAt);
        assert.isString(saved.sync?.nextAttemptAt);
      }).pipe(Effect.provide(app));
    }),
  );

  it.effect("checks socket DNS results and permits explicit hostname and CIDR exceptions", () =>
    Effect.gen(function* () {
      const { address } = yield* HttpServer.HttpServer;

      if (!NetAddress.isInetAddress(address)) return yield* Effect.die("Expected a TCP listener");

      const byName = `http://localhost:${address.port}/private-feed.ics`;
      const byIp = `http://127.0.0.1:${address.port}/private-feed.ics`;

      const download = (url: string, allowedHosts: string) =>
        Effect.gen(function* () {
          const { checkDestination } = yield* IcsFeedPolicy;

          return yield* fetchIcsFeed(url, { maxBytes: 1024, checkDestination });
        }).pipe(Effect.provide(network(allowedHosts)), Effect.catchTag("ConfigError", Effect.die));

      const blockedDns = yield* download(byName, "").pipe(Effect.flip);
      assert.equal(blockedDns.kind, "network");
      assert.notInclude(blockedDns.message, "private-feed");
      const blockedIp = yield* download(byIp, "").pipe(Effect.flip);
      assert.equal(blockedIp.kind, "destination");

      const named = yield* download(byName, "LOCALHOST.");
      const cidr = yield* download(byName, "127.0.0.1/32");
      const literal = yield* download(byIp, "127.0.0.1/32");

      for (const response of [named, cidr, literal]) {
        assert.equal(response.kind, "snapshot");

        if (response.kind === "snapshot") assert.equal(response.text, feed);
      }
    }),
  );
});
