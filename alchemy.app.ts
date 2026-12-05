import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { Config, Effect, Layer, Option, Redacted } from "effect";

const configBindings = Effect.gen(function* () {
  const names = [
    "CALENDAR_TABLE_PREFIX",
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

const accessSettings = (name: string) =>
  Effect.gen(function* () {
    const subdomain = yield* Config.String("FRIDGEDOOR_WORKERS_SUBDOMAIN");
    const team = yield* Config.String("FRIDGEDOOR_ACCESS_TEAM");
    const configuredEmails = yield* Config.Redacted("FRIDGEDOOR_ACCESS_EMAILS");

    const emails = Redacted.value(configuredEmails)
      .split(",")
      .map((email) => email.trim());

    if (
      !/^[a-z0-9-]+$/.test(subdomain) ||
      !/^[a-z0-9-]+$/.test(team) ||
      emails.some((email) => !/^[^\s@]+@[^\s@]+$/.test(email))
    ) {
      return yield* Effect.die(
        "Set a valid workers.dev subdomain, Access team and Access email list",
      );
    }

    const application = yield* Cloudflare.Access.Application("AppAccess", {
      type: "self_hosted",
      name,
      domain: `${name}.${subdomain}.workers.dev`,
      policies: [{ decision: "allow", include: emails.map((email) => ({ email })) }],
    });

    return {
      ACCESS_ISSUER: `https://${team}.cloudflareaccess.com`,
      ACCESS_AUD: application.aud,
    };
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
  "fridgedoor",
  { providers: Cloudflare.providers(), state },
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack;
    const { dev } = yield* Alchemy.AlchemyContext;

    const name =
      stage === "prod"
        ? "fridgedoor"
        : `fridgedoor-${stage.toLowerCase().replaceAll(/[^a-z0-9-]/g, "-")}`;

    const port = yield* Config.Port("FRIDGEDOOR_DEV_PORT").pipe(Config.withDefault(1337));

    const store = yield* Config.Literals(["do-sqlite", "hyperdrive"], "FRIDGEDOOR_STORE").pipe(
      Config.withDefault("do-sqlite"),
    );

    const secretBindings = yield* configBindings;
    const access = dev ? { FRIDGEDOOR_LOCAL: "true" } : yield* accessSettings(name);
    const connection = store === "hyperdrive" ? yield* hyperdrive(dev) : undefined;

    const storageBindings: Record<string, Cloudflare.Hyperdrive.Connection> = {};

    if (connection) storageBindings["HYPERDRIVE"] = connection;

    const worker = yield* Cloudflare.Worker("app", {
      name,
      dev: { host: "127.0.0.1", port, strictPort: true },
      main: "./apps/server/src/cloudflare/worker.ts",
      compatibility: { date: "2026-10-26", flags: ["nodejs_compat", "enable_request_signal"] },
      observability: { enabled: false },
      workersDev: { enabled: true, previewsEnabled: false },
      assets: {
        directory: "./apps/web/dist",
        notFoundHandling: "single-page-application",
        runWorkerFirst: true,
      },
      env: {
        ...secretBindings,
        ...access,
        FRIDGEDOOR_STORE: store,
        HOUSEHOLD: Cloudflare.DurableObject("Household", { storage: "sqlite" }),
        ...storageBindings,
      },
    });

    return { url: worker.url };
  }),
);
