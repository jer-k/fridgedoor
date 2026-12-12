import { expect, test as base, type Page } from "@playwright/test";
import { Effect, Predicate } from "effect";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { isolatedPostgresUrl } from "../../apps/server/test/isolated-postgres.ts";

async function withHouseholdServer(
  page: Page,
  databaseUrl: string,
  use: (origin: string) => Promise<void>,
  demoData: boolean,
) {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const address = listener.address();

  if (address === null || Predicate.isString(address)) throw new Error("Expected a TCP address");
  await new Promise<void>((resolve) => listener.close(() => resolve()));

  const origin = `http://127.0.0.1:${address.port}`;

  const server = spawn(process.execPath, ["apps/server/src/node/main.ts"], {
    env: {
      ...process.env,
      PORT: String(address.port),
      DATABASE_URL: databaseUrl,
      FRIDGEDOOR_DEMO_DATA: String(demoData),
      FRIDGEDOOR_DEMO_TIME_ZONE: "America/Los_Angeles",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const closed = once(server, "close");
  let logs = "";
  server.stdout.on("data", (chunk: Buffer) => {
    logs += chunk.toString();
  });
  server.stderr.on("data", (chunk: Buffer) => {
    logs += chunk.toString();
  });

  try {
    await expect
      .poll(async () => (await fetch(`${origin}/api/health`).catch(() => undefined))?.ok, {
        timeout: 10_000,
      })
      .toBe(true);
    await use(origin);
  } catch (cause) {
    throw new Error(`Household test server logs:\n${logs}`, { cause });
  } finally {
    await page.close();
    server.kill("SIGTERM");
    await closed;
  }
}

export async function isolatedHousehold(
  page: Page,
  use: (origin: string) => Promise<void>,
  { demoData = false } = {},
) {
  const pgUrl = process.env["TEST_DATABASE_URL"];

  if (pgUrl === undefined) {
    await withHouseholdServer(page, ":memory:", use, demoData);

    return;
  }

  await Effect.runPromise(
    Effect.scoped(
      isolatedPostgresUrl(pgUrl).pipe(
        Effect.flatMap((url) =>
          Effect.promise(() => withHouseholdServer(page, url, use, demoData)),
        ),
      ),
    ),
  );
}

export const test = base.extend<{ emptyHousehold: string }>({
  emptyHousehold: ({ page }, use) => isolatedHousehold(page, use),
});
