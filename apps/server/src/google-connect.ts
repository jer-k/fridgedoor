import { NodeRuntime } from "@effect/platform-node";
import { Config, Console, Effect, Option, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";
import { parseArgs } from "node:util";
import { LoopbackError, connectWithLoopback } from "./google-loopback.ts";

const usage = `Connect a Google account to a fridgedoor server.

Usage: pnpm google:connect --server http://fridgedoor.local:3000

Options:
  --server URL          fridgedoor server URL (or FRIDGEDOOR_URL)
  --client-id ID        OAuth client ID (or GOOGLE_CLIENT_ID)
  --client-secret VALUE OAuth client secret (or GOOGLE_CLIENT_SECRET, preferred)
  --port PORT           fixed loopback port (default: random)
  --login-hint EMAIL    preselect a Google account
`;

const { values } = parseArgs({
  options: {
    server: { type: "string" },
    "client-id": { type: "string" },
    "client-secret": { type: "string" },
    port: { type: "string" },
    "login-hint": { type: "string" },
    help: { type: "boolean" },
  },
});

const fromFlagOrEnv = (flag: string | undefined, name: string) =>
  flag === undefined
    ? Config.String(name).pipe(Config.option, Effect.map(Option.getOrUndefined))
    : Effect.succeed(flag);

const program = Effect.gen(function* () {
  if (values.help === true) return yield* Console.log(usage);

  const serverUrl = yield* fromFlagOrEnv(values.server, "FRIDGEDOOR_URL");
  const clientId = yield* fromFlagOrEnv(values["client-id"], "GOOGLE_CLIENT_ID");
  const clientSecret = yield* fromFlagOrEnv(values["client-secret"], "GOOGLE_CLIENT_SECRET");

  if (serverUrl === undefined || clientId === undefined || clientSecret === undefined) {
    return yield* new LoopbackError({
      message: `A server URL, client ID and client secret are required.\n\n${usage}`,
    });
  }

  const account = yield* connectWithLoopback({
    serverUrl,
    clientId,
    clientSecret: Redacted.make(clientSecret),
    ...(values.port === undefined ? undefined : { port: Number(values.port) }),
    ...(values["login-hint"] === undefined ? undefined : { loginHint: values["login-hint"] }),
    onAuthorizationUrl: (url) =>
      Console.log(`Open this address in a browser on this computer and sign in:\n\n${url}\n`),
  });

  yield* Console.log(`Connected Google account ${account.email ?? account.id}.`);
});

program.pipe(
  Effect.catchTag("LoopbackError", ({ message }) =>
    Console.error(message).pipe(Effect.andThen(Effect.sync(() => (process.exitCode = 1)))),
  ),
  Effect.provide(FetchHttpClient.layer),
  NodeRuntime.runMain,
);
