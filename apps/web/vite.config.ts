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

/**
 * Workbench case modules. They are also dependency-scan entries, so a cold
 * dev server optimizes every dependency they import before the first page
 * loads, rather than re-optimizing and reloading open pages mid-test.
 */
const workbenchCases = [
  "src/**/*.cases.ts",
  "../../packages/calendar/src/ui/**/*.cases.ts",
  "../../packages/carousel/src/**/*.cases.ts",
];

export default defineConfig(({ mode }) => ({
  cacheDir: cacheDirs.get(mode) ?? "node_modules/.vite",
  plugins: [
    DevToolsVite.plugin({
      port: devtoolsPort(mode),
      dispatch: true,
      fields: ["reason", "index", "step", "motion", "playing"],
      workbench: {
        cases: workbenchCases.map((glob) => (glob.startsWith("src/") ? `/${glob}` : glob)),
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
  optimizeDeps: {
    entries: ["index.html", ...workbenchCases],
    include: ["@effect/ui-devtools", "@effect/ui/testing"],
  },
  server: {
    host: true,
    proxy,
  },
  preview: { proxy },
}));
