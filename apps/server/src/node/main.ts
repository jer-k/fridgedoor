import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { Config, Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { DemoInitialization } from "../demo-data.ts";
import { apiLayer } from "../api.ts";
import { DatabaseLive } from "./database.ts";
import { IcsFeedHttpLive, IcsFeedPolicyLive } from "./ics-feed-network.ts";

import { staticApp } from "./static-app.ts";
import { NodeSyncScheduler } from "./sync-driver.ts";

const HttpLive = Layer.unwrap(
  Effect.gen(function* () {
    const port = yield* Config.Port("PORT").pipe(Config.withDefault(3000));

    return NodeHttpServer.layer(createServer, { port });
  }),
);

const platform = Layer.mergeAll(IcsFeedHttpLive, IcsFeedPolicyLive, NodeSyncScheduler);

const assets = staticApp(fileURLToPath(new URL("../../../web/dist/", import.meta.url)));

const Main = HttpRouter.serve(Layer.merge(apiLayer(platform), assets)).pipe(
  Layer.provide([DemoInitialization.pipe(Layer.provideMerge(DatabaseLive)), HttpLive]),
);

Layer.launch(Main).pipe(NodeRuntime.runMain);
