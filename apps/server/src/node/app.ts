import { nodePhotoLibrary } from "./photo-library.ts";
import { ConfigProvider, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { fileURLToPath } from "node:url";
import { AdminConfiguration } from "../admin/access.ts";
import { DemoInitialization } from "../demo-data.ts";
import { apiLayer } from "../api.ts";
import { DatabaseLive } from "./database.ts";
import { NodeIcsFeedAliases } from "./ics-feed-aliases.ts";
import { IcsFeedHttpLive, IcsFeedPolicyLive } from "./ics-feed-network.ts";
import { nodePrivatePhotos } from "./private-photos.ts";
import { staticApp } from "./static-app.ts";
import { NodeSyncScheduler } from "./sync-driver.ts";
import { WeatherProviderNode } from "./weather-provider.ts";

const platform = Layer.mergeAll(IcsFeedHttpLive, IcsFeedPolicyLive, NodeSyncScheduler);

const assets = staticApp(fileURLToPath(new URL("../../../web/dist/", import.meta.url)));

const admin = AdminConfiguration.layer.pipe(
  Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ preserveEmptyStrings: true }))),
);

export const nodeApp = (photos: ReturnType<typeof nodePhotoLibrary>) =>
  HttpRouter.serve(Layer.merge(apiLayer(platform, WeatherProviderNode, admin), assets)).pipe(
    Layer.provide([
      DemoInitialization.pipe(Layer.provideMerge(DatabaseLive)),
      nodePrivatePhotos(),
      photos,
    ]),
    Layer.provide(NodeIcsFeedAliases),
  );

export const NodeApp = nodeApp(nodePhotoLibrary());
