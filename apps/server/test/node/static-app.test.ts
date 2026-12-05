import { NodeHttpServer } from "@effect/platform-node";
import { assert, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HttpClient, HttpRouter, HttpServerResponse } from "effect/http";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { staticApp } from "../../src/node/static-app.ts";

it.effect("serves files and SPA routes alongside the API", () =>
  Effect.gen(function* () {
    const temporary = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-static-"))),
      (path) => Effect.promise(() => rm(path, { recursive: true, force: true })),
    );

    const directory = join(temporary, "dist");
    const outside = join(temporary, "outside.txt");
    const index = join(directory, "index.html");
    yield* Effect.promise(() => mkdir(directory));
    yield* Effect.promise(() => writeFile(outside, "Outside the asset root"));
    yield* Effect.promise(() => symlink(outside, join(directory, "outside.txt")));
    yield* Effect.promise(() => symlink(outside, join(directory, "outside")));

    yield* Effect.promise(() => writeFile(index, "<main>Fridgedoor</main>"));
    yield* Effect.promise(() => writeFile(join(directory, "app.js"), "export {};"));

    yield* Effect.promise(() => writeFile(join(directory, "manifest.webmanifest"), "{}"));
    yield* Effect.promise(() => writeFile(join(directory, "icon.svg"), "<svg/>"));
    yield* Effect.promise(() => writeFile(join(directory, "icon.png"), ""));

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

      for (const [path, type] of [
        ["/manifest.webmanifest", "application/manifest+json"],
        ["/icon.svg", "image/svg+xml"],
        ["/icon.png", "image/png"],
      ] as const) {
        const asset = yield* client.get(path);
        assert.include(asset.headers["content-type"], type);
      }

      assert.strictEqual(yield* health.text, "healthy");
      assert.strictEqual(yield* root.text, "<main>Fridgedoor</main>");
      assert.strictEqual(yield* deep.text, "<main>Fridgedoor</main>");
      assert.strictEqual(yield* script.text, "export {};");
      assert.strictEqual((yield* client.get("/api/missing")).status, 404);
      assert.strictEqual((yield* client.get("/missing.js")).status, 404);
      assert.strictEqual((yield* client.get("/outside.txt")).status, 404);
      assert.strictEqual((yield* client.get("/outside")).status, 404);

      yield* Effect.promise(() => rm(index));
      yield* Effect.promise(() => symlink(outside, index));
      assert.strictEqual((yield* client.get("/")).status, 404);
      assert.strictEqual((yield* client.get("/settings/calendars")).status, 404);
    }).pipe(Effect.provide(server));
  }),
);
