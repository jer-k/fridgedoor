import { fileURLToPath } from "node:url";
import { DevToolsVite } from "@effect/ui-devtools/node";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, normalizePath, type Plugin } from "vite";
import { legacyLayer } from "./legacy-layer.ts";

const proxy = {
  "/api": { target: `http://localhost:${process.env["SERVER_PORT"] ?? 3000}`, changeOrigin: false },
};

const cacheDirs = new Map([
  ["workbench-test", "node_modules/.vite-workbench-test"],
  ["verify", "node_modules/.vite-verify"],
]);

const fields = ["reason", "index", "step", "motion", "playing"];

/**
 * Workbench case modules. They are also dependency-scan entries, so a cold
 * dev server optimizes every dependency they import before the first page
 * loads, rather than re-optimizing and reloading open pages mid-test.
 */
const workbenchCases = [
  "test/**/*.cases.ts",
  "../../packages/calendar/test/ui/**/*.cases.ts",
  "../../packages/components/test/**/*.cases.ts",
];

const workbenchBase = [
  "/src/components/ui/theme.css",
  "/src/styles.css",
  "@fridgedoor/calendar/ui/base.css",
  "@fridgedoor/components/swipe-actions/base.css",
  "@fridgedoor/components/pager/base.css",
  "@fridgedoor/components/marquee/base.css",
  "@fridgedoor/components/lightbox/base.css",
  "@fridgedoor/components/dashboard-grid/base.css",
  "@fridgedoor/components/overflow-group/base.css",
  "@fridgedoor/components/pull-to-refresh/base.css",
  "@fridgedoor/components/flip-clock/base.css",
  "@fridgedoor/components/ticker/base.css",
];

const workbenchDefaults = [
  "@fridgedoor/calendar/ui/default.css",
  "@fridgedoor/components/marquee/default.css",
  "@fridgedoor/components/pager/default.css",
  "@fridgedoor/components/carousel/default.css",
  "@fridgedoor/components/swipe-actions/default.css",
  "@fridgedoor/components/lightbox/default.css",
  "@fridgedoor/components/dashboard-grid/default.css",
  "@fridgedoor/components/overflow-group/default.css",
  "@fridgedoor/components/pull-to-refresh/default.css",
  "@fridgedoor/components/flip-clock/default.css",
  "@fridgedoor/components/ticker/default.css",
];

const workbenchFixtures = [
  "../../packages/calendar/test/ui/month-demo.cases.css",
  "../../packages/calendar/test/ui/time-grid.cases.css",
  "../../packages/components/test/pull-to-refresh.cases.css",
  "/test/workbench/photo-demos.css",
  "../../packages/components/test/carousel.cases.css",
  "../../packages/components/test/overflow-group.cases.css",
];

const workbenchClientId = normalizePath(
  fileURLToPath(new URL("./workbench-client.js", import.meta.url)),
);

/** Use the web app as the module's base while Vite emits the workbench HTML at the site root. */
const staticWorkbench: Plugin = {
  name: "fridgedoor-static-workbench",
  apply: "build",
  resolveId(id) {
    if (id === "/workbench-client.js") return workbenchClientId;
  },
  load(id) {
    if (id !== workbenchClientId) return;

    const cases = workbenchCases.map((glob) => (glob.startsWith("test/") ? `./${glob}` : glob));

    const setup = [...workbenchBase, ...workbenchDefaults, ...workbenchFixtures].map((path) =>
      path.startsWith("/") ? `.${path}` : path,
    );

    return [
      ...setup.map((path) => `import ${JSON.stringify(path)};`),
      'import { DevTools } from "@effect/ui-devtools";',
      `DevTools.attach({ fields: ${JSON.stringify(fields)}, panel: !new URLSearchParams(location.search).has("bare") });`,
      `void DevTools.workbench(import.meta.glob(${JSON.stringify(cases)}));`,
    ].join("\n");
  },
};

const devtoolsPort = (mode: string) => {
  if (mode === "verify") return Number(process.env["VERIFY_DEVTOOLS_PORT"] ?? 4776);

  return mode === "workbench-test" ? 4775 : undefined;
};

export default defineConfig(({ mode }) => {
  if (mode === "workbench-static") {
    return {
      root: fileURLToPath(new URL("./workbench", import.meta.url)),
      publicDir: "../public",
      plugins: [legacyLayer(), tailwindcss(), staticWorkbench],
      build: { outDir: "../dist-workbench", emptyOutDir: true },
    };
  }

  return {
    cacheDir: cacheDirs.get(mode) ?? "node_modules/.vite",
    plugins: [
      legacyLayer(),
      tailwindcss(),
      DevToolsVite.plugin({
        port: devtoolsPort(mode),
        dispatch: true,
        fields,
        workbench: {
          cases: workbenchCases.map((glob) => (glob.startsWith("test/") ? `/${glob}` : glob)),
          setup: [
            ...workbenchBase,
            ...(mode === "workbench-test" ? [] : workbenchDefaults),
            ...workbenchFixtures,
          ],
        },
      }),
    ],
    optimizeDeps: {
      entries: ["index.html", ...workbenchCases],
      include: ["@effect/ui-devtools", "effect/ui/testing"],
    },
    server: {
      host: true,
      proxy,
    },
    preview: { proxy },
  };
});
