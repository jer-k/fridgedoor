import { defineConfig } from "@playwright/test";

const port = 6184;

const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testMatch: ["accessibility.ts", "guides.ts"],
  fullyParallel: true,
  workers: 4,
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "../../playwright-report/storybook" }],
  ],
  outputDir: "../../test-results/storybook",
  use: { baseURL, browserName: "chromium", reducedMotion: "reduce" },
  projects: [
    { name: "phone", use: { viewport: { width: 390, height: 844 }, colorScheme: "dark" } },
    { name: "wall", use: { viewport: { width: 1920, height: 1080 }, colorScheme: "light" } },
  ],
  webServer: {
    cwd: "../../apps/web",
    command: `pnpm preview --outDir build/storybook-static --host 127.0.0.1 --port ${port} --strictPort`,
    url: `${baseURL}/index.json`,
  },
});
