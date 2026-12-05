import { NodeHttpServer } from "@effect/platform-node";
import { assert, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HttpClient, HttpRouter, HttpServerResponse } from "effect/http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { staticApp } from "../../src/node/static-app.ts";

it.effect("serves files and SPA routes alongside the API", () =>
  Effect.gen(function* () {
    const directory = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-static-"))),
      (path) => Effect.promise(() => rm(path, { recursive: true, force: true })),
    );

    yield* Effect.promise(() =>
      writeFile(join(directory, "index.html"), "<main>Fridgedoor</main>"),
    );
    yield* Effect.promise(() => writeFile(join(directory, "app.js"), "export {};"));

    const server = HttpRouter.serve(
      Layer.merge(
        staticApp(directory),
        HttpRouter.add("GET", "/api/health", HttpServerResponse.text("healthy")),
      ),
      { disableListenLog: true, disableLogger: true },
    ).pipe(Layer.provideMerge(NodeHttpServer.layerTest));

    yield* Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const health = yield* client.get("/api/health");
      const root = yield* client.get("/");
      const deep = yield* client.get("/settings/calendars");
      const script = yield* client.get("/app.js");

      assert.strictEqual(yield* health.text, "healthy");
      assert.strictEqual(yield* root.text, "<main>Fridgedoor</main>");
      assert.strictEqual(yield* deep.text, "<main>Fridgedoor</main>");
      assert.strictEqual(yield* script.text, "export {};");
      assert.strictEqual((yield* client.get("/api/missing")).status, 404);
      assert.strictEqual((yield* client.get("/missing.js")).status, 404);
    }).pipe(Effect.provide(server));
  }),
);
