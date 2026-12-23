import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { ConfigProvider, Effect, Layer, Logger } from "effect";
import { lstat, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { isAbsolute } from "node:path";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedHttpLive, IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { verificationApp } from "./app.ts";

const launch = Effect.gen(function* () {
  const revision = (yield* Effect.tryPromise(() =>
    readFile(new URL("./revision.txt", import.meta.url), "utf8"),
  )).trim();

  const database = process.env["DATABASE_URL"];
  const port = process.env["PORT"];

  if (
    !/^[a-f0-9]{40}$/u.test(revision) ||
    process.argv.length !== 2 ||
    !database ||
    !isAbsolute(database) ||
    !port ||
    !/^[1-9]\d{0,4}$/u.test(port) ||
    Number(port) > 65535
  ) {
    return yield* Effect.fail("Invalid verification release or service settings");
  }

  const file = yield* Effect.tryPromise(() => lstat(database));

  if (
    !file.isFile() ||
    file.size === 0 ||
    file.nlink !== 1 ||
    file.uid !== process.getuid?.() ||
    (file.mode & 0o777) !== 0o600
  ) {
    return yield* Effect.fail("Expected an existing private database");
  }

  return yield* verificationApp(revision).pipe(
    Layer.provide([
      layerUrl(database),
      IcsFeedPolicyLive,
      IcsFeedHttpLive,
      NodeHttpServer.layer(createServer, {
        host: "127.0.0.1",
        port: Number(port),
        gracefulShutdownTimeout: "5 seconds",
      }),
    ]),
    Layer.provide(
      ConfigProvider.layer(
        ConfigProvider.fromUnknown({
          GOOGLE_CLIENT_ID: process.env["GOOGLE_CLIENT_ID"],
          GOOGLE_CLIENT_SECRET: process.env["GOOGLE_CLIENT_SECRET"],
        }),
      ),
    ),
    Layer.launch,
  );
});

launch.pipe(Effect.provide(Logger.layer([])), NodeRuntime.runMain({ disableErrorReporting: true }));
