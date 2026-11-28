import { DevToolsVite } from "@effect/ui-devtools/node";
import { defineConfig } from "vite";

const proxy = {
  "/api": `http://localhost:${process.env["SERVER_PORT"] ?? 3000}`,
};

export default defineConfig({
  plugins: [
    DevToolsVite.plugin({ workbench: { cases: "/src/**/*.cases.ts", setup: "/src/styles.css" } }),
  ],
  server: {
    // Listen on the LAN so a tablet can load the dev server.
    host: true,
    proxy,
  },
  preview: { proxy },
});
