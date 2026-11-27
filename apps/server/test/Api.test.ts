import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, layer } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/Api";
import type { DatabaseDialect } from "@fridgedoor/domain/Health";
import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { ApiLive } from "../src/Api.ts";
import { layerUrl } from "../src/Database.ts";

const TestServer = (url: string) =>
  HttpRouter.serve(ApiLive, { disableListenLog: true, disableLogger: true }).pipe(
    Layer.provide(layerUrl(url)),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );

// Server tests run against every database we support. Postgres joins when
// TEST_DATABASE_URL is set, e.g. against `docker compose up -d postgres`.
const pgUrl = process.env["TEST_DATABASE_URL"];

const databases: ReadonlyArray<{ dialect: DatabaseDialect; url: string }> = [
  { dialect: "sqlite", url: ":memory:" },
  ...(pgUrl === undefined ? [] : [{ dialect: "pg" as const, url: pgUrl }]),
];

describe.each(databases)("$dialect", ({ dialect, url }) => {
  layer(TestServer(url))((it) => {
    it.effect("reports a healthy database", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const health = yield* client.system.health();
        assert.strictEqual(health.status, "ok");
        assert.strictEqual(health.database, dialect);
      }),
    );
  });
});
