import { ConfigProvider, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { fileURLToPath } from "node:url";
import { AdminConfiguration } from "../admin/access.ts";
import { DemoInitialization } from "../demo-data.ts";
import { apiLayer } from "../api.ts";
import type { PushProvider } from "../push/provider.ts";
import { DatabaseLive } from "./database.ts";
import { NodeIcsFeedAliases } from "./ics-feed-aliases.ts";
import { IcsFeedHttpLive, IcsFeedPolicyLive } from "./ics-feed-network.ts";
import { nodePrivatePhotos } from "./private-photos.ts";
import { staticApp } from "./static-app.ts";
import { NodeSyncScheduler } from "./sync-driver.ts";
import { WeatherProviderNode } from "./weather-provider.ts";
import { NodePushProvider } from "./web-push.ts";

const platform = Layer.mergeAll(IcsFeedHttpLive, IcsFeedPolicyLive, NodeSyncScheduler);

const assets = staticApp(fileURLToPath(new URL("../../../web/dist/", import.meta.url)));

const admin = AdminConfiguration.layer.pipe(
  Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ preserveEmptyStrings: true }))),
);

export const nodeApp = <E>(provider: Layer.Layer<PushProvider, E>) =>
  HttpRouter.serve(
    Layer.merge(apiLayer(platform, WeatherProviderNode, admin, provider), assets),
  ).pipe(
    Layer.provide([DemoInitialization.pipe(Layer.provideMerge(DatabaseLive)), nodePrivatePhotos()]),
    Layer.provide(NodeIcsFeedAliases),
  );

export const NodeApp = nodeApp(NodePushProvider);
