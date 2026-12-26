import "temporal-polyfill/global";
import type {
  DurableObjectNamespace,
  DurableObjectState,
  Request as WorkerRequest,
  Fetcher,
  Hyperdrive,
} from "@cloudflare/workers-types";
import { PgClient } from "@effect/sql-pg";
import { SqliteClient } from "@effect/sql-sqlite-do";
import { ConfigProvider, Effect, Layer, ManagedRuntime, Redacted } from "effect";
import { FetchHttpClient, HttpRouter } from "effect/http";
import { AdminConfiguration } from "../admin/access.ts";
import { apiLayer } from "../api.ts";
import { calendarPrefix, migratedDatabase } from "../database.ts";
import { DemoInitialization } from "../demo-data.ts";
import { SyncScheduler } from "../feeds/sync-scheduler.ts";
import { WorkerFeedPolicy } from "./feed-policy.ts";
import { alarmDriver, runAlarm } from "./sync-driver.ts";

interface Env {
  readonly HOUSEHOLD: DurableObjectNamespace;
  readonly ASSETS: Fetcher;
  readonly HYPERDRIVE?: Hyperdrive;
  readonly FRIDGEDOOR_ADMIN_DEMO?: "true" | "false";
  readonly FRIDGEDOOR_ADMIN_EMAIL?: string;
  readonly FRIDGEDOOR_ADMIN_PASSWORD?: string;
  readonly FRIDGEDOOR_STORE: "do-sqlite" | "hyperdrive";
  readonly FRIDGEDOOR_PREVIEW_CALENDAR?: "true" | "false" | "backfill";
  readonly FRIDGEDOOR_DEMO_DATA?: "true" | "false";
  readonly FRIDGEDOOR_DEMO_TIME_ZONE?: string;
}

const database = (state: DurableObjectState, env: Env) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const prefix = yield* calendarPrefix;

      if (env.FRIDGEDOOR_STORE === "hyperdrive") {
        if (!env.HYPERDRIVE) return yield* Effect.die("The Hyperdrive binding is required");

        return migratedDatabase(
          PgClient.layer({ url: Redacted.make(env.HYPERDRIVE.connectionString) }),
          prefix,
        );
      }

      return migratedDatabase(SqliteClient.layer({ storage: state.storage }), prefix);
    }),
  );

const makeHousehold = async (state: DurableObjectState, env: Env) => {
  const runtime = ManagedRuntime.make(SyncScheduler.layer(alarmDriver(state.storage)));
  const scheduler = await runtime.runPromise(SyncScheduler);

  const platform = Layer.mergeAll(
    DemoInitialization.pipe(Layer.provideMerge(database(state, env))),
    FetchHttpClient.layer,
    WorkerFeedPolicy,
    Layer.succeed(SyncScheduler, scheduler),
  );

  const admin = AdminConfiguration.layer.pipe(
    Layer.provide(
      ConfigProvider.layer(ConfigProvider.fromUnknown(env, { preserveEmptyStrings: true })),
    ),
  );

  const api = apiLayer(platform, undefined, admin).pipe(
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))),
  );

  const app = HttpRouter.toWebHandler(api, { disableLogger: true });

  await app.ready();
  await Effect.runPromise(scheduler.reschedule);

  return { handler: app.handler, scheduler };
};

export class Household {
  private readonly app: ReturnType<typeof makeHousehold>;

  constructor(state: DurableObjectState, env: Env) {
    this.app = state.blockConcurrencyWhile(() => makeHousehold(state, env));
  }

  async fetch(request: Request) {
    return (await this.app).handler(request);
  }

  async alarm() {
    const { scheduler } = await this.app;

    await Effect.runPromise(runAlarm(scheduler));
  }
}

export default {
  fetch(request: WorkerRequest, env: Env) {
    const { pathname } = new URL(request.url);

    if (pathname === "/api" || pathname.startsWith("/api/")) {
      const household = env.HOUSEHOLD.get(env.HOUSEHOLD.idFromName("household"));

      return household.fetch(request);
    }

    return env.ASSETS.fetch(request);
  },
};
