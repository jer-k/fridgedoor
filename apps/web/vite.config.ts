import { DevToolsVite } from "@effect/ui-devtools/node";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [DevToolsVite.plugin()],
  server: {
    // Listen on the LAN so a tablet can load the dev server.
    host: true,
    proxy: {
      "/api": `http://localhost:${process.env["SERVER_PORT"] ?? 3000}`,
    },
  },
});
