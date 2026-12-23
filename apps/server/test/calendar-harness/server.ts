import { fakeClientId, fakeClientSecret } from "@fridgedoor/calendar/testing/google";
import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { ConfigProvider, Context, Effect, Layer, Logger, Predicate, Queue, Redacted } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import type { Serializable } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { apiLayer } from "../../src/api.ts";
import { DatabaseLive } from "../../src/node/database.ts";
import { NodeIcsFeedAliases } from "../../src/node/ics-feed-aliases.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { nodePrivatePhotos } from "../../src/node/private-photos.ts";
import { staticApp } from "../../src/node/static-app.ts";
import { NodeSyncScheduler } from "../../src/node/sync-driver.ts";
import { googleFixture } from "./google.ts";
import { actions, type Action } from "./scenario.ts";

const assets = staticApp(fileURLToPath(new URL("../../../web/dist/", import.meta.url)));

const fixture = googleFixture();

const app = HttpRouter.serve(Layer.merge(apiLayer(NodeSyncScheduler), assets), {
  disableListenLog: true,
}).pipe(
  Layer.provide([
    DatabaseLive,
    IcsFeedPolicyLive,
    NodeIcsFeedAliases,
    nodePrivatePhotos(),
    fixture.layer,
    Logger.layer([]),
  ]),
  Layer.provide(
    ConfigProvider.layer(
      ConfigProvider.fromUnknown({
        DATABASE_URL: process.env["DATABASE_URL"],
        GOOGLE_CLIENT_ID: fakeClientId,
        GOOGLE_CLIENT_SECRET: Redacted.value(fakeClientSecret),
      }),
    ),
  ),
  Layer.provideMerge(
    NodeHttpServer.layer(() => createServer({ keepAliveTimeout: 60_000 }), {
      host: "127.0.0.1",
      port: 0,
      gracefulShutdownTimeout: "1 second",
    }),
  ),
);

const run = Effect.gen(function* () {
  if (
    process.env["NODE_ENV"] !== "test" ||
    process.env["DATABASE_URL"] === undefined ||
    !process.send
  ) {
    throw new Error("Calendar harness needs a test process with an isolated database and IPC");
  }

  const send = process.send.bind(process);
  const inbox = yield* Queue.unbounded<Action>();

  const onMessage = (message: Serializable) => {
    const action = actions.find((candidate) => message === candidate);

    if (action !== undefined) Queue.offerUnsafe(inbox, action);
  };

  process.on("message", onMessage);
  yield* Effect.addFinalizer(() => Effect.sync(() => process.off("message", onMessage)));

  const serveUntilRestart = Effect.scoped(
    Effect.gen(function* () {
      const context = yield* Layer.build(app);
      const { address } = Context.get(context, HttpServer.HttpServer);

      if (!Predicate.isTagged(address, "InetAddressV4")) throw new Error("Expected IPv4");
      send({ port: address.port, credential: fixture.credential });

      while (true) {
        const action = yield* Queue.take(inbox);

        if (action === "restart") return;

        fixture[action]();
        send(action);
      }
    }),
  );

  return yield* Effect.forever(serveUntilRestart);
});

run.pipe(Effect.scoped, NodeRuntime.runMain);
