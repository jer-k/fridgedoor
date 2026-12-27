import { defineConfig, type Project } from "@playwright/test";
import { viewports } from "./e2e/support/viewports.ts";

const apiPort = 3100;

const previewPort = 4173;

const workbenchPort = 4174;

const staticWorkbenchPort = 4175;

const baseURL = `http://127.0.0.1:${previewPort}`;

export const workbenchURL = `http://127.0.0.1:${workbenchPort}/__workbench/`;

const staticWorkbenchURL = `http://127.0.0.1:${staticWorkbenchPort}`;

const cloudflareSpec = "cloudflare.spec.ts";

const cloudflareURL = "http://127.0.0.1:4176";

const mcpPort = 4177;

export const cloudflareMcpURL = `http://127.0.0.1:${mcpPort}/mcp`;

const staticWorkbenchSpec = "static-workbench.spec.ts";

/**
 * Opens one workbench case before the component projects. The first page a fresh server
 * answers has to compile every module, which can outlast an assertion in CI.
 */
const workbenchWarmUp = "workbench-warm-up.setup.ts";

const calendarHarnessSpec = "calendar-providers.spec.ts";

const calendarVerificationSpecs = ["calendar-verification.spec.ts", "roundtrip.spec.ts"];

const calendarVerificationContracts = [
  "calendar-verification-contract.spec.ts",
  "roundtrip-contract.spec.ts",
];

/** App specs exercise the built app against a database. Component specs use the workbench. */
const appSpecs = [
  calendarHarnessSpec,
  "smoke.spec.ts",
  "tasks.spec.ts",
  "tasks-onboarding.spec.ts",
  "discard-changes.spec.ts",
  "discard-event.spec.ts",
  "check-off-flicker.spec.ts",
  "task-tabs-steady.spec.ts",
  "task-row-steady.spec.ts",
  "household.spec.ts",
  "household-time-zone.spec.ts",
  "rewards.spec.ts",
  "allowances.spec.ts",
  "admin.spec.ts",
  "admin-auth.spec.ts",
  "display-pairing.spec.ts",
  "household-photos.spec.ts",
  "list-templates.spec.ts",
  "shopping-aisles.spec.ts",
  "task-recognition.spec.ts",
  "displays.spec.ts",
  "display-appearance.spec.ts",
  "display-screensaver.spec.ts",
  "reminders.spec.ts",
  "calendar-removal.spec.ts",
  "calendar-interaction.spec.ts",
  "discard-schedule.spec.ts",
  "calendar-chores.spec.ts",
  "calendar-metadata.spec.ts",
  "calendar-travel.spec.ts",
  "kitchen-timers.spec.ts",
  "departure-preparation.spec.ts",
  "countdowns.spec.ts",
  "announcements.spec.ts",
  "discard-today.spec.ts",
  "tonight.spec.ts",
  "outage-display.spec.ts",
  "settings-loading.spec.ts",
  "meal-groceries.spec.ts",
  "weekly-groceries.spec.ts",
  "wall-text.spec.ts",
  "temporal-fallback.spec.ts",
];

const suites = ["all", "components", "app", "cloudflare", "calendar"] as const;

const suite = process.env["E2E_SUITE"] ?? "all";

if (!suites.some((name) => name === suite)) {
  throw new Error(`E2E_SUITE must be one of ${suites.join(", ")}, got "${suite}"`);
}

const matrix = process.env["E2E_MATRIX"] ?? "full";

if (matrix !== "quick" && matrix !== "full") {
  throw new Error(`Unknown E2E_MATRIX "${matrix}"`);
}

if (matrix === "quick" && suite !== "app" && suite !== "components") {
  throw new Error("The quick matrix requires E2E_SUITE=app or components");
}

const calendarHarnessIgnore =
  suite !== "calendar" && process.env["TEST_DATABASE_URL"] !== undefined
    ? [calendarHarnessSpec]
    : [];

const browsers: ReadonlyArray<"chromium" | "webkit"> =
  !process.env["CI"] && process.env["PLAYWRIGHT_SKIP_WEBKIT"] === "1"
    ? ["chromium"]
    : ["chromium", "webkit"];

const usesWorkbench = suite === "all" || suite === "components";

const warmUpName = (browserName: string) => `workbench warm-up (${browserName})`;

const browserProjects: Project[] =
  suite === "cloudflare"
    ? []
    : browsers.flatMap((browserName) =>
        viewports
          .filter(({ name }) => suite !== "components" || name !== "phone portrait")
          .map(({ name, width, height }) => ({
            name: `${browserName} / ${name}`,
            ...(name === "phone portrait" && suite !== "calendar" && { testMatch: appSpecs }),
            testIgnore:
              suite === "components"
                ? [
                    ...appSpecs,
                    staticWorkbenchSpec,
                    cloudflareSpec,
                    ...calendarVerificationSpecs,
                    ...calendarVerificationContracts,
                  ]
                : [
                    staticWorkbenchSpec,
                    cloudflareSpec,
                    ...calendarHarnessIgnore,
                    ...calendarVerificationContracts,
                    ...(suite !== "calendar" ? calendarVerificationSpecs : []),
                  ],
            ...(usesWorkbench && { dependencies: [warmUpName(browserName)] }),
            use: { browserName, viewport: { width, height }, hasTouch: true },
          })),
      );

/**
 * Playwright matches grep against the project, file, suites, title and tags.
 * New specs run in both engines by default. Native task touches require a
 * portrait Chromium tablet. Keep the landscape-only theme assertions as well.
 */
const quickComponents = {
  "chromium / tablet portrait": /.*/,
  "webkit / wall display": /.*/,
  "chromium / tablet landscape": /component-theme\.spec\.ts/,
  "webkit / tablet landscape": /component-theme\.spec\.ts/,
};

const quickSqlite = {
  "chromium / phone portrait": /.*/,
  "chromium / tablet portrait": /tasks\.spec\.ts/,
  "chromium / tablet landscape": /@landscape\b/,
  "webkit / wall display": /.*/,
  "webkit / phone portrait": /@phone\b/,
  "webkit / tablet portrait": /@tablet\b/,
  "webkit / tablet landscape": /@landscape\b/,
};

const quickPostgres = {
  "chromium / phone portrait": /@pg(?:\s|$)/,
  "chromium / tablet portrait": /tasks\.spec\.ts|@pg-tablet\b/,
  "chromium / tablet landscape": /@pg-landscape\b|@landscape\b/,
  "webkit / tablet portrait": /@pg-webkit\b/,
};

const filters: Readonly<Record<string, RegExp>> =
  suite === "components"
    ? quickComponents
    : process.env["TEST_DATABASE_URL"]
      ? quickPostgres
      : quickSqlite;

const projects: Project[] =
  matrix === "full"
    ? browserProjects
    : browserProjects.flatMap((project) => {
        const grep = filters[project.name ?? ""];

        return grep === undefined ? [] : [{ ...project, grep }];
      });

if (usesWorkbench) {
  projects.push(
    ...browsers.map((browserName) => ({
      name: warmUpName(browserName),
      testMatch: workbenchWarmUp,
      use: { browserName },
    })),
  );
}

if (suite === "calendar") {
  projects.push({
    name: "calendar verification contracts",
    testMatch: calendarVerificationContracts,
  });
}

if (usesWorkbench) {
  projects.push({
    name: "chromium / static workbench",
    testMatch: staticWorkbenchSpec,
    use: { browserName: "chromium", baseURL: staticWorkbenchURL },
  });
}

if (suite !== "components" && suite !== "calendar") {
  projects.push({
    name: "cloudflare",
    testMatch: cloudflareSpec,
    use: { baseURL: cloudflareURL },
  });
}

/**
 * Linux WebKit (#107) and Chromium (#109) lost the Vite host to a Node
 * 26.13.1 V8 fast API deoptimization abort in Buffer.byteLength while
 * sending the optimized Effect module. Only disable fast API calls for this
 * process. NODE_OPTIONS rejects the flag. Restore the root pnpm dev:web
 * command and remove cwd after a Node upgrade fixes the abort and both
 * affected Linux shards pass without this workaround.
 */
const workbenchServer = {
  command: `node --no-turbo-fast-api-calls node_modules/vite/bin/vite.js --host 127.0.0.1 --port ${workbenchPort} --strictPort --mode workbench-test`,
  cwd: "apps/web",
  url: workbenchURL,
};

const staticWorkbenchServer = {
  command: `pnpm build:workbench && pnpm --filter @fridgedoor/web preview --host 127.0.0.1 --port ${staticWorkbenchPort} --strictPort --mode workbench-static`,
  url: staticWorkbenchURL,
};

const appServers = [
  {
    command: "node apps/server/test/start-e2e-server.ts",
    env: { PORT: String(apiPort) },
    url: `http://127.0.0.1:${apiPort}/api/health`,
    gracefulShutdown: { signal: "SIGTERM" as const, timeout: 5000 },
  },
  {
    command: `pnpm --filter @fridgedoor/web preview --host 127.0.0.1 --port ${previewPort} --strictPort`,
    env: { SERVER_PORT: String(apiPort) },
    url: baseURL,
  },
];

const cloudflareServer = {
  command: "pnpm exec alchemy dev --config alchemy.app.ts --stage e2e",
  env: { FRIDGEDOOR_DEV_PORT: "4176", ALCHEMY_HOME: ".alchemy/e2e-home" },
  url: `${cloudflareURL}/api/health`,
  timeout: 60_000,
  gracefulShutdown: { signal: "SIGTERM" as const, timeout: 5000 },
};

const mcpServer = {
  command: "pnpm exec alchemy dev --config alchemy.mcp.ts --stage e2e",
  env: {
    FRIDGEDOOR_MCP_DEV_PORT: String(mcpPort),
    FRIDGEDOOR_API_URL: cloudflareURL,
    ALCHEMY_HOME: ".alchemy/e2e-mcp-home",
  },
  port: mcpPort,
  timeout: 60_000,
  gracefulShutdown: { signal: "SIGTERM" as const, timeout: 5000 },
};

export default defineConfig({
  testDir: "./e2e",
  ...(suite === "app" && { testMatch: [...appSpecs, cloudflareSpec] }),
  ...(suite === "calendar" && {
    testMatch: [
      calendarHarnessSpec,
      ...calendarVerificationSpecs,
      ...calendarVerificationContracts,
    ],
  }),
  fullyParallel: true,
  reporter: [["list"], ["html", { open: "never" }]],
  projects,
  use: { baseURL, trace: "retain-on-failure" },
  webServer:
    suite === "calendar"
      ? []
      : [
          ...(suite === "app" || suite === "cloudflare"
            ? []
            : [workbenchServer, staticWorkbenchServer]),
          ...(suite === "components" || suite === "cloudflare" ? [] : appServers),
          ...(suite === "components" ? [] : [cloudflareServer, mcpServer]),
        ],
});
