import { defineConfig } from "@playwright/test";

const port = process.env.CONSUMER_PORT ?? "6173";

const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  use: { baseURL, browserName: "chromium" },
  webServer: {
    command: `./node_modules/.bin/vite preview --outDir storybook-static --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
  },
});
