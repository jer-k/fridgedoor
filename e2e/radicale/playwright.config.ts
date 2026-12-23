import { defineConfig } from "@playwright/test";
import { viewports } from "../support/viewports.ts";

export default defineConfig({
  testMatch: "sync.ts",
  outputDir: "../../test-results/radicale",
  use: { timezoneId: "America/Los_Angeles", serviceWorkers: "block", hasTouch: true },
  projects: (["chromium", "webkit"] as const).flatMap((browserName) =>
    viewports.map(({ name, width, height }) => ({
      name: `${browserName} / ${name}`,
      use: { browserName, viewport: { width, height } },
    })),
  ),
});
