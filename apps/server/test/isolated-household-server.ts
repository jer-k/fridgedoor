import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { Context, Effect, Layer, Predicate } from "effect";
import { HttpServer } from "effect/http";
import { createServer } from "node:http";
import { NodeApp } from "../src/node/app.ts";

NodeApp.pipe(
  Layer.provideMerge(NodeHttpServer.layer(createServer, { host: "127.0.0.1", port: 0 })),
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
