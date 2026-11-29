import { defineConfig, type Project } from "@playwright/test";

const apiPort = 3100;

const previewPort = 4173;

const workbenchPort = 4174;

const baseURL = `http://127.0.0.1:${previewPort}`;

export const workbenchURL = `http://127.0.0.1:${workbenchPort}/__workbench/`;

const viewports = [
  { name: "tablet portrait", width: 820, height: 1180 },
  { name: "tablet landscape", width: 1180, height: 820 },
  { name: "wall display", width: 1920, height: 1080 },
];

const browsers: ReadonlyArray<"chromium" | "webkit"> =
  !process.env["CI"] && process.env["PLAYWRIGHT_SKIP_WEBKIT"] === "1"
    ? ["chromium"]
    : ["chromium", "webkit"];

const projects: Project[] = browsers.flatMap((browserName) =>
  viewports.map(({ name, width, height }) => ({
    name: `${browserName} / ${name}`,
    use: { browserName, viewport: { width, height }, hasTouch: true },
  })),
);

export default defineConfig({
  testDir: "./e2e",
  reporter: [["list"], ["html", { open: "never" }]],
  projects,
  use: { baseURL, trace: "retain-on-failure" },
  webServer: [
    {
      command: `pnpm dev:web --host 127.0.0.1 --port ${workbenchPort} --strictPort --mode workbench-test`,
      url: workbenchURL,
    },
    {
      command: "node apps/server/test/start-e2e-server.ts",
      env: { PORT: String(apiPort) },
      url: `http://127.0.0.1:${apiPort}/api/health`,
      gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    },
    {
      command: `pnpm --filter @fridgedoor/web preview --host 127.0.0.1 --port ${previewPort} --strictPort`,
      env: { SERVER_PORT: String(apiPort) },
      url: baseURL,
    },
  ],
});
