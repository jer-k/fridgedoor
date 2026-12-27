import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { ConfigProvider, Context, Effect, Layer, Predicate, Schema } from "effect";
import { HttpServer } from "effect/http";
import { on } from "node:events";
import { createServer } from "node:http";
import { nodePhotoLibrary } from "../src/node/photo-library.ts";
import { NodeApp, nodeApp } from "../src/node/app.ts";

/** Keep Playwright's pooled API sockets open across browser interactions. */
const keepAliveTimeout = 60_000;

/** A live update stream left open by a closed page must not outlast the test timeout. */
const gracefulShutdownTimeout = "1 second";

const app =
  process.env["TEST_HOUSEHOLD_PHOTOS"] === "1"
    ? nodeApp(nodePhotoLibrary({ FRIDGEDOOR_PHOTO_LIBRARY_ENABLED: "true" }))
    : NodeApp;

const server = () =>
  app.pipe(
    Layer.provideMerge(
      NodeHttpServer.layer(() => createServer({ keepAliveTimeout }), {
        host: "127.0.0.1",
        port: 0,
        gracefulShutdownTimeout,
      }),
    ),
    Layer.tap((context) =>
      Effect.sync(() => {
        const { address } = Context.get(context, HttpServer.HttpServer);

        if (!Predicate.isTagged(address, "InetAddressV4") || !process.send) {
          throw new Error("Expected an isolated household on IPv4 with IPC");
        }

        process.send(address.port);
      }),
    ),
  );

/** Keep the imported modules warm while giving each household its own layer scope. */
const serveRepeatedly = Effect.gen(function* () {
  const requests = on(process, "message", { close: ["disconnect"] });
  const receive = Effect.promise(() => requests.next());

  yield* Effect.addFinalizer(() =>
    Effect.promise(async () => {
      await requests.return?.();
    }),
  );

  for (let start = yield* receive; !start.done; start = yield* receive) {
    const databaseUrl = Schema.decodeUnknownSync(Schema.String)(start.value[0]);

    const stop = yield* Effect.scoped(
      Layer.build(server()).pipe(
        Effect.andThen(receive),
        Effect.provide(
          ConfigProvider.layer(
            ConfigProvider.fromEnvRecord({ ...process.env, DATABASE_URL: databaseUrl }),
          ),
        ),
      ),
    );

    if (stop.done) return;

    Schema.decodeUnknownSync(Schema.Literal("stop"))(stop.value[0]);

    process.send?.("stopped");
  }
});

NodeRuntime.runMain(
  process.argv.includes("--repeat") ? Effect.scoped(serveRepeatedly) : Layer.launch(server()),
);
