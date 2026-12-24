import { fakeClientId, fakeClientSecret } from "@fridgedoor/calendar/testing/google";
import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import {
  ConfigProvider,
  Context,
  Effect,
  Layer,
  Logger,
  Predicate,
  Queue,
  Redacted,
  Schema,
} from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import type { Serializable } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { apiLayer } from "../../src/api.ts";
import { DatabaseLive } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { staticApp } from "../../src/node/static-app.ts";
import { NodeSyncScheduler } from "../../src/node/sync-driver.ts";
import { verificationApp } from "../calendar-verification/app.ts";
import { caldavFixture } from "./caldav.ts";
import { icsFixture } from "./ics.ts";
import { googleFixture } from "./google.ts";
import { actions, providers, type Action } from "./scenario.ts";

const assets = staticApp(fileURLToPath(new URL("../../../web/dist/", import.meta.url)));

const provider = Schema.decodeUnknownSync(Schema.Literals(providers))(
  process.env["CALENDAR_FIXTURE"],
);

const google = provider === "google" ? googleFixture() : undefined;

const fixture = google ?? (provider === "ics" ? icsFixture() : caldavFixture());

const household = HttpRouter.serve(Layer.merge(apiLayer(NodeSyncScheduler), assets), {
  disableListenLog: true,
});

const restricted = verificationApp("a".repeat(40));

let pin: string | undefined;

const app = (verify: boolean) =>
  (verify ? restricted : household).pipe(
    Layer.provide([DatabaseLive, IcsFeedPolicyLive, fixture.layer, Logger.layer([])]),
    Layer.provide(
      ConfigProvider.layer(
        ConfigProvider.fromUnknown({
          DATABASE_URL: process.env["DATABASE_URL"],
          ...(provider === "google" && {
            ...(!verify &&
              !pin && {
                FRIDGEDOOR_ADMIN_EMAIL: "admin@example.test",
                FRIDGEDOOR_ADMIN_PASSWORD: "synthetic:pass word",
              }),
            FRIDGEDOOR_GOOGLE_WRITE_PIN: verify ? undefined : pin,
            GOOGLE_CLIENT_ID: fakeClientId,
            GOOGLE_CLIENT_SECRET: Redacted.value(fakeClientSecret),
          }),
        }),
      ),
    ),
    Layer.provideMerge(
      NodeHttpServer.layer(() => createServer({ keepAliveTimeout: 60_000 }), {
        host: "127.0.0.1",
        port: 0,
        gracefulShutdownTimeout: "1 second",
      }),
    ),
  );

const run = Effect.gen(function* () {
  if (
    process.env["NODE_ENV"] !== "test" ||
    process.env["DATABASE_URL"] === undefined ||
    !process.send
  ) {
    throw new Error("Calendar harness needs a test process with an isolated database and IPC");
  }

  const send = process.send.bind(process);
  const inbox = yield* Queue.unbounded<Action>();

  const onMessage = (message: Serializable) => {
    if (Predicate.hasProperty(message, "pin") && Predicate.isString(message.pin)) {
      pin = message.pin;
      Queue.offerUnsafe(inbox, "restart");

      return;
    }

    const action = actions.find((candidate) => message === candidate);

    if (action !== undefined) Queue.offerUnsafe(inbox, action);
  };

  process.on("message", onMessage);
  yield* Effect.addFinalizer(() => Effect.sync(() => process.off("message", onMessage)));

  let verify = false;

  const serveUntilRestart = Effect.scoped(
    Effect.gen(function* () {
      const context = yield* Layer.build(app(verify));
      const { address } = Context.get(context, HttpServer.HttpServer);

      if (!Predicate.isTagged(address, "InetAddressV4")) throw new Error("Expected IPv4");
      send({ port: address.port, credential: fixture.credential });

      while (true) {
        const action = yield* Queue.take(inbox);

        if (action === "restart" || action === "verify") {
          verify = action === "verify";

          return;
        }

        if (action === "read-validators") {
          if (!("readValidators" in fixture)) throw new Error("Expected an ICS fixture");
          send({ validators: fixture.readValidators() });

          continue;
        }

        if (action === "inventory") {
          if (google === undefined) throw new Error("Expected Google fixture");
          send(google.inventory());
          continue;
        }

        if (
          action === "race" ||
          action === "fail-list" ||
          action === "fail-token" ||
          action === "lose-write" ||
          action === "primary" ||
          action === "secondary" ||
          action === "reader" ||
          action === "writer" ||
          action === "read-scope" ||
          action === "remote-edit"
        ) {
          if (google === undefined) throw new Error("Expected Google fixture");
          google[action]();
        } else fixture[action]();
        send(action);
      }
    }),
  );

  return yield* Effect.forever(serveUntilRestart);
});

run.pipe(Effect.scoped, NodeRuntime.runMain);
