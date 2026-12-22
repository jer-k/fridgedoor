import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { Context, Effect, Layer, Predicate } from "effect";
import { HttpServer } from "effect/http";
import { createServer } from "node:http";
import { NodeApp } from "../src/node/app.ts";

/** Keep Playwright's pooled API sockets open across browser interactions. */
const keepAliveTimeout = 60_000;

/** A live update stream left open by a closed page must not outlast the test timeout. */
const gracefulShutdownTimeout = "1 second";

NodeApp.pipe(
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
  Layer.launch,
  NodeRuntime.runMain,
);
