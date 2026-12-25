import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { Config, ConfigProvider, Effect, Layer, Option, Redacted } from "effect";

import { adminBindings, workerConfig } from "./apps/server/src/cloudflare/admin-bindings.ts";
import { appStage } from "./apps/server/src/cloudflare/app-stage.ts";
import {
  demoDataForStage,
  previewCalendarForStage,
} from "./apps/server/src/cloudflare/demo-stage.ts";

const configBindings = Effect.gen(function* () {
  const names = [
    "FRIDGEDOOR_ADMIN_DEMO",
    "CALENDAR_TABLE_PREFIX",
    "FRIDGEDOOR_DEMO_TIME_ZONE",
    "CALENDAR_ICS_MAX_BYTES",
    "CALENDAR_ICS_TIMEOUT_MS",
    "CALENDAR_ICS_POLL_INTERVAL_SECONDS",
    "CALENDAR_GOOGLE_POLL_INTERVAL_SECONDS",
    "CALENDAR_CALDAV_POLL_INTERVAL_SECONDS",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_REDIRECT_URI",
  ];

  const values = yield* Effect.forEach(names, (name) =>
    Config.option(Config.String(name)).pipe(
      Effect.map(Option.match({ onNone: () => [], onSome: (value) => [[name, value]] })),
    ),
  );

  const googleSecret = yield* Config.option(Config.Redacted("GOOGLE_CLIENT_SECRET"));

  const bindings: Record<string, string | Redacted.Redacted<string>> = Object.fromEntries(
    values.flat(),
  );

  if (Option.isSome(googleSecret)) bindings["GOOGLE_CLIENT_SECRET"] = googleSecret.value;

  return bindings;
});

const hyperdrive = (dev: boolean) =>
  Effect.gen(function* () {
    const host = yield* Config.String("FRIDGEDOOR_PG_HOST");
    const port = yield* Config.Port("FRIDGEDOOR_PG_PORT").pipe(Config.withDefault(5432));
    const database = yield* Config.String("FRIDGEDOOR_PG_DATABASE");
    const user = yield* Config.String("FRIDGEDOOR_PG_USER");
    const password = yield* Config.Redacted("FRIDGEDOOR_PG_PASSWORD");

    const origin = { scheme: "postgres" as const, host, port, database, user, password };

    const options = { origin, caching: { disabled: true } };

    return yield* dev
      ? Cloudflare.Hyperdrive.Connection("Database", {
          ...options,
          dev: { ...origin, sslmode: "disable" },
        })
      : Cloudflare.Hyperdrive.Connection("Database", options);
  });

const state = Layer.unwrap(
  Effect.map(Alchemy.AlchemyContext, ({ dev }) =>
    dev ? Alchemy.localState() : Cloudflare.state(),
  ),
);

export default Alchemy.Stack(
  "fridgedoor-app",
  {
    providers: Cloudflare.providers(),
    state,
    secrets: [
      Alchemy.Secrets.DotEnv(),
      Alchemy.Secrets.ProcessEnv(),
      ConfigProvider.layer(Effect.map(ConfigProvider.ConfigProvider, workerConfig)),
    ],
  },
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack;
    const { dev } = yield* Alchemy.AlchemyContext;

    const routing = appStage(stage, dev);

    if (!routing) {
      return yield* Effect.die(
        "Use a lowercase Preview name starting with a letter and ending with a letter or digit, up to 52 characters",
      );
    }

    const store = yield* Config.Literals(["do-sqlite", "hyperdrive"], "FRIDGEDOOR_STORE").pipe(
      Config.withDefault("do-sqlite"),
    );

    const requestedDemo = yield* Config.option(
      Config.Literals(["true", "false"], "FRIDGEDOOR_DEMO_DATA"),
    );

    const demo = demoDataForStage(stage, store, Option.getOrUndefined(requestedDemo));

    const port = yield* Config.Port("FRIDGEDOOR_DEV_PORT").pipe(Config.withDefault(1337));

    const secretBindings = yield* configBindings;

    const admin = yield* adminBindings(!dev ? "public" : stage === "e2e" ? "test" : "local");

    const connection = store === "hyperdrive" ? yield* hyperdrive(dev) : undefined;

    const storageBindings: Record<string, Cloudflare.Hyperdrive.Connection> = {};

    if (connection) storageBindings["HYPERDRIVE"] = connection;

    const worker = yield* Cloudflare.Worker("app", {
      ...routing,
      dev: { host: "127.0.0.1", port, strictPort: true },
      main: "./apps/server/src/cloudflare/worker.ts",
      compatibility: { date: "2026-10-26", flags: ["nodejs_compat", "enable_request_signal"] },
      observability: { enabled: false },
      assets: {
        directory: "./apps/web/dist",
        notFoundHandling: "single-page-application",
        runWorkerFirst: true,
      },
      env: {
        ...secretBindings,
        ...admin,
        FRIDGEDOOR_STORE: store,
        FRIDGEDOOR_DEMO_DATA: demo ? "true" : "false",
        FRIDGEDOOR_PREVIEW_CALENDAR: previewCalendarForStage(stage, dev, demo) ? "true" : "false",
        HOUSEHOLD: Cloudflare.DurableObject("Household", { storage: "sqlite" }),
        ...storageBindings,
      },
    });

    return { url: worker.url };
  }),
);
