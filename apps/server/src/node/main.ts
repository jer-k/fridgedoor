import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { Config, Effect, Layer } from "effect";
import { createServer } from "node:http";
import { NodeApp } from "./app.ts";

const gracefulShutdownTimeout = "5 seconds";

const HttpLive = Layer.unwrap(
  Effect.gen(function* () {
    const port = yield* Config.Port("PORT").pipe(Config.withDefault(3000));

    return NodeHttpServer.layer(createServer, { port, gracefulShutdownTimeout });
  }),
);

NodeApp.pipe(Layer.provide(HttpLive), Layer.launch, NodeRuntime.runMain);
