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
import { apiLayer } from "../api.ts";
import { calendarPrefix, migratedDatabase } from "../database.ts";
import { DemoInitialization } from "../demo-data.ts";
import { SyncScheduler } from "../sync-scheduler.ts";
import { authorize } from "./access.ts";
import { WorkerFeedPolicy } from "./feed-policy.ts";
import { alarmDriver, runAlarm } from "./sync-driver.ts";

interface Env {
  readonly HOUSEHOLD: DurableObjectNamespace;
  readonly ASSETS: Fetcher;
  readonly HYPERDRIVE?: Hyperdrive;
  readonly FRIDGEDOOR_STORE: "do-sqlite" | "hyperdrive";
  readonly FRIDGEDOOR_DEMO_DATA?: "true" | "false";
  readonly FRIDGEDOOR_DEMO_TIME_ZONE?: string;
  readonly FRIDGEDOOR_LOCAL?: "true";
  readonly ACCESS_ISSUER?: string;
  readonly ACCESS_AUD?: string;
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

  const api = apiLayer(platform).pipe(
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
  async fetch(request: WorkerRequest, env: Env) {
    if (
      env.FRIDGEDOOR_LOCAL !== "true" &&
      !(await authorize(request, env.ACCESS_ISSUER, env.ACCESS_AUD))
    ) {
      return new Response("Forbidden", { status: 403 });
    }

    const { pathname } = new URL(request.url);

    if (pathname === "/api" || pathname.startsWith("/api/")) {
      const household = env.HOUSEHOLD.get(env.HOUSEHOLD.idFromName("household"));

      return household.fetch(request);
    }

    return env.ASSETS.fetch(request);
  },
};
