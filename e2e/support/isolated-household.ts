import { test as base, type Page } from "@playwright/test";
import { Effect, Predicate } from "effect";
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

async function withHouseholdServer(
  page: Page,
  databaseUrl: string,
  use: (origin: string) => Promise<void>,
  {
    demoData = false,
    allowLocalCalendarFeed = false,
    householdPhotos = false,
    adminDemo = false,
    adminCredentials,
  }: HouseholdOptions,
) {
  const server = spawn(process.execPath, ["apps/server/test/isolated-household-server.ts"], {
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
  server.stdout?.on("data", (chunk: Buffer) => {
    logs += chunk.toString();
  });
  server.stderr?.on("data", (chunk: Buffer) => {
    logs += chunk.toString();
  });

  try {
    const signal = AbortSignal.timeout(10_000);

    const ready = async () => {
      const [port] = await once(server, "message", { signal });

      if (!Predicate.isNumber(port) || !Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("Expected the bound household server port");
      }

      const origin = `http://127.0.0.1:${port}`;
      const response = await fetch(`${origin}/api/health`, { signal });

      if (!response.ok) throw new Error(`Household health check failed with ${response.status}`);

      return origin;
    };

    const exited = once(server, "close").then(([code, reason]) => {
      throw new Error(`Household server exited during startup (${code ?? reason})`);
    });

    const origin = await Promise.race([ready(), exited]);
    await use(origin);
  } catch (cause) {
    throw new Error(`Household test server logs:\n${logs}`, { cause });
  } finally {
    try {
      await page.close();
    } finally {
      server.kill("SIGTERM");
      await closed;
    }
  }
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

export const test = base.extend<{ emptyHousehold: string; allowLocalCalendarFeed: boolean }>({
  allowLocalCalendarFeed: [false, { option: true }],
  emptyHousehold: ({ page, allowLocalCalendarFeed }, use) =>
    isolatedHousehold(page, use, { allowLocalCalendarFeed }),
});
