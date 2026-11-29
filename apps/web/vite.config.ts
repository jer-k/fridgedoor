import { DevToolsVite } from "@effect/ui-devtools/node";
import { defineConfig } from "vite";

const proxy = {
  "/api": `http://localhost:${process.env["SERVER_PORT"] ?? 3000}`,
};

const cacheDirs = new Map([
  ["workbench-test", "node_modules/.vite-workbench-test"],
  ["verify", "node_modules/.vite-verify"],
]);

const devtoolsPort = (mode: string) => {
  if (mode === "verify") return Number(process.env["VERIFY_DEVTOOLS_PORT"] ?? 4776);

  return mode === "workbench-test" ? 4775 : undefined;
};

export default defineConfig(({ mode }) => ({
  cacheDir: cacheDirs.get(mode) ?? "node_modules/.vite",
  plugins: [
    DevToolsVite.plugin({
      port: devtoolsPort(mode),
      dispatch: true,
      fields: ["reason", "index", "step", "motion", "playing"],
      workbench: {
        cases: [
          "/src/**/*.cases.ts",
          "../../packages/calendar/src/ui/**/*.cases.ts",
          "../../packages/carousel/src/**/*.cases.ts",
        ],
        setup: [
          "/src/styles.css",
          "@fridgedoor/calendar/ui/styles.css",
          "@fridgedoor/carousel/pager/styles.css",
          "@fridgedoor/carousel/carousel/styles.css",
          "@fridgedoor/carousel/lightbox/styles.css",
          "../../packages/carousel/src/carousel.cases.css",
        ],
      },
    }),
  ],
  optimizeDeps: { include: ["@effect/ui-devtools", "@effect/ui/testing"] },
  server: {
    host: true,
    proxy,
  },
  preview: { proxy },
}));
