import { NodeHttpServer } from "@effect/platform-node";
import { ConfigProvider, Effect, Layer, Logger } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { apiLayer } from "../../src/api.ts";
import { HouseholdChanges } from "../../src/changes/household-changes.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const scheduler = SyncScheduler.layer({
  concurrency: 2,
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

export const observations = () => ({ publications: 0, logs: new Array<string>() });

export function server(url: string, config: Record<string, string>, observed = observations()) {
  const logs = Logger.layer([
    Logger.make((entry) => observed.logs.push(Logger.formatJson.log(entry))),
  ]);

  const db = Layer.effect(
    HouseholdChanges,
    Effect.gen(function* () {
      const changes = yield* HouseholdChanges;
      const sql = yield* SqlClient.SqlClient;

      const count = sql.afterCommit(
        Effect.sync(() => {
          observed.publications += 1;
        }),
      );

      return { ...changes, notify: Effect.andThen(changes.notify, count) };
    }),
  ).pipe(Layer.provideMerge(layerUrl(url)));

  return HttpRouter.serve(apiLayer(scheduler), { disableListenLog: true }).pipe(
    Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive]),
    Layer.provideMerge(db),
    Layer.provideMerge(NodeHttpServer.layerTest),
    Layer.provide(
      ConfigProvider.layer(ConfigProvider.fromUnknown(config, { preserveEmptyStrings: true })),
    ),
    Layer.provide(logs),
  );
}

export const email = "admin@example.test";

export const password = "synthetic:pass word";

export const basic = (user: string, secret: string) => `Basic ${btoa(`${user}:${secret}`)}`;

export const config = { FRIDGEDOOR_ADMIN_EMAIL: email, FRIDGEDOOR_ADMIN_PASSWORD: password };

export const demo = { FRIDGEDOOR_ADMIN_DEMO: "true" };

export const header = { "x-fridgedoor-admin": "1" };

export const credentials = { authorization: basic(email, password) };

export const allowed = { ...header, ...credentials };

export const requests = Effect.gen(function* () {
  const client = yield* HttpClient.HttpClient;

  return (request: HttpClientRequest.HttpClientRequest, headers: Record<string, string> = {}) =>
    client.execute(HttpClientRequest.setHeaders(request, headers));
});

const pg = process.env["TEST_DATABASE_URL"];

export const databases = [
  { dialect: "SQLite", database: Effect.succeed(":memory:") },
  ...(pg === undefined ? [] : [{ dialect: "Postgres", database: isolatedPostgresUrl(pg) }]),
];
