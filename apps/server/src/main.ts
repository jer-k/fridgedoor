import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { Config, Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { createServer } from "node:http";
import { ApiLive } from "./api.ts";
import { DatabaseLive } from "./database.ts";

const HttpLive = Layer.unwrap(
  Effect.gen(function* () {
    const port = yield* Config.Port("PORT").pipe(Config.withDefault(3000));

    return NodeHttpServer.layer(createServer, { port });
  }),
);

const Main = HttpRouter.serve(ApiLive).pipe(Layer.provide([DatabaseLive, HttpLive]));

Layer.launch(Main).pipe(NodeRuntime.runMain);
