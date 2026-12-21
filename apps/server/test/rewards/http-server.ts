import { NodeHttpServer } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import { FetchHttpClient, HttpRouter } from "effect/http";
import { apiLayer } from "../../src/api.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";

const idleScheduler = SyncScheduler.layer({
  concurrency: 2,
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

export const rewardsServer = (url: string) =>
  HttpRouter.serve(apiLayer(idleScheduler), { disableListenLog: true, disableLogger: true }).pipe(
    Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive, layerUrl(url)]),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );
