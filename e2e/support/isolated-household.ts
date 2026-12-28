import { test as base, type Page } from "./browser-test.ts";
import { Effect, Schema } from "effect";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { isolatedPostgresUrl } from "../../apps/server/test/isolated-postgres.ts";

interface HouseholdOptions {
  readonly demoData?: boolean;
  readonly allowLocalCalendarFeed?: boolean;
  readonly householdPhotos?: boolean;
  readonly adminDemo?: boolean;
  readonly adminCredentials?: { readonly email: string; readonly password: string };
}

const serverDeadline = 10_000;

/** Bound the warm process's memory growth on long Playwright runs. */
const householdsPerProcess = 20;

const ServerPort = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 }));

const ServerStopped = Schema.Literal("stopped");

function spawnHouseholdServer(
  {
    demoData = false,
    allowLocalCalendarFeed = false,
    householdPhotos = false,
    adminDemo = false,
    adminCredentials,
  }: HouseholdOptions,
  databaseUrl?: string,
) {
  const args = ["apps/server/test/isolated-household-server.ts"];

  if (databaseUrl === undefined) args.push("--repeat");

  const server = spawn(process.execPath, args, {
    env: {
      ...process.env,
      ...(allowLocalCalendarFeed && { CALENDAR_ALLOWED_HOSTS: "127.0.0.1" }),
      TEST_HOUSEHOLD_PHOTOS: householdPhotos ? "1" : undefined,
      NODE_ENV: "test",
      FRIDGEDOOR_ADMIN_EMAIL: adminCredentials?.email,
      FRIDGEDOOR_ADMIN_PASSWORD: adminCredentials?.password,
      FRIDGEDOOR_ADMIN_DEMO: String(adminDemo),
      DATABASE_URL: databaseUrl,
      FRIDGEDOOR_DEMO_DATA: String(demoData),
      FRIDGEDOOR_DEMO_TIME_ZONE: "America/Los_Angeles",
    },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });

  const closed = new Promise<void>((resolve) => server.once("close", () => resolve()));
  let logs = "";

  const append = (chunk: Buffer | Error) => {
    logs = (logs + chunk.toString()).slice(-64_000);
  };

  server.stdout?.on("data", append);
  server.stderr?.on("data", append);
  server.on("error", append);

  const close = async () => {
    server.kill("SIGTERM");
    const deadline = setTimeout(() => server.kill("SIGKILL"), 3000);

    try {
      await closed;
    } finally {
      clearTimeout(deadline);
    }
  };

  const receive = async <A>(
    schema: Schema.Decoder<A>,
    signal: AbortSignal,
    command?: string,
  ): Promise<A> => {
    if (!server.connected) throw new Error("Household server disconnected");

    const controller = new AbortController();
    const pending = AbortSignal.any([signal, controller.signal]);

    try {
      const message = once(server, "message", { signal: pending }).then(([value]) =>
        Schema.decodeUnknownSync(schema)(value),
      );

      const exited = once(server, "disconnect", { signal: pending }).then(() => {
        throw new Error("Household server disconnected");
      });

      const response = Promise.race([message, exited]);

      if (command !== undefined) server.send(command);

      return await response;
    } finally {
      controller.abort();
    }
  };

  return {
    close,
    start: async (url?: string) => {
      const signal = AbortSignal.timeout(serverDeadline);
      const port = await receive(ServerPort, signal, url);

      const origin = `http://127.0.0.1:${port}`;
      const response = await fetch(`${origin}/api/health`, { signal });
      await response.arrayBuffer();

      if (!response.ok) throw new Error(`Household health check failed with ${response.status}`);

      return origin;
    },
    stop: async () => {
      try {
        await receive(ServerStopped, AbortSignal.timeout(serverDeadline), "stop");
      } catch (cause) {
        await close();
        throw cause;
      }
    },
    clearLogs: () => {
      logs = "";
    },
    error: (cause: unknown) => new Error(`Household test server logs:\n${logs}`, { cause }),
  };
}

async function withHouseholdServer(
  page: Page,
  databaseUrl: string,
  use: (origin: string) => Promise<void>,
  options: HouseholdOptions,
  workerServer?: ReturnType<typeof spawnHouseholdServer>,
) {
  const server = workerServer ?? spawnHouseholdServer(options, databaseUrl);
  let origin: string | undefined;

  try {
    try {
      origin = await server.start(workerServer === undefined ? undefined : databaseUrl);
      await use(origin);
    } finally {
      try {
        await page.close();
      } finally {
        if (workerServer === undefined || origin === undefined) await server.close();
        else await server.stop();
      }
    }
  } catch (cause) {
    throw server.error(cause);
  }

  server.clearLogs();
}

export async function isolatedHousehold(
  page: Page,
  use: (origin: string) => Promise<void>,
  options: HouseholdOptions = {},
) {
  await withIsolatedHouseholdDatabase(process.env["TEST_DATABASE_URL"], ":memory:", (url) =>
    withHouseholdServer(page, url, use, options),
  );
}

export async function withIsolatedHouseholdDatabase(
  pgUrl: string | undefined,
  sqlitePath: string,
  use: (databaseUrl: string) => Promise<void>,
) {
  if (pgUrl === undefined) {
    await use(sqlitePath);

    return;
  }

  await Effect.runPromise(
    Effect.scoped(
      isolatedPostgresUrl(pgUrl).pipe(Effect.flatMap((url) => Effect.promise(() => use(url)))),
    ),
  );
}

export const test = base.extend<
  { emptyHousehold: string; allowLocalCalendarFeed: boolean },
  { householdWorker: () => Promise<ReturnType<typeof spawnHouseholdServer>> }
>({
  householdWorker: [
    // oxlint-disable-next-line eslint/no-empty-pattern -- Playwright requires a destructured fixture parameter.
    async ({}, use) => {
      let server: ReturnType<typeof spawnHouseholdServer> | undefined;
      let households = 0;

      try {
        await use(async () => {
          if (server === undefined || households === householdsPerProcess) {
            await server?.close();
            server = spawnHouseholdServer({});
            households = 0;
          }

          households += 1;

          return server;
        });
      } finally {
        await server?.close();
      }
    },
    { scope: "worker" },
  ],
  allowLocalCalendarFeed: [false, { option: true }],
  emptyHousehold: ({ page, allowLocalCalendarFeed, householdWorker }, use) =>
    allowLocalCalendarFeed
      ? isolatedHousehold(page, use, { allowLocalCalendarFeed })
      : withIsolatedHouseholdDatabase(process.env["TEST_DATABASE_URL"], ":memory:", async (url) =>
          withHouseholdServer(page, url, use, {}, await householdWorker()),
        ),
});
