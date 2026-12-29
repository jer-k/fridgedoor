import { fileURLToPath } from "node:url";
import { DevToolsVite } from "@effect/ui-devtools/node";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, normalizePath, type Plugin } from "vite";
import { legacyLayer } from "./legacy-layer.ts";

const proxy = {
  "/api": { target: `http://localhost:${process.env["SERVER_PORT"] ?? 3000}`, changeOrigin: false },
};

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
  "/test/components/ui/showcase.css",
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
const staticWorkbench = (testing: boolean): Plugin => ({
  name: "fridgedoor-static-workbench",
  apply: "build",
  resolveId(id) {
    if (id === "/workbench-client.js") return workbenchClientId;
  },
  load(id) {
    if (id !== workbenchClientId) return;

    const cases = workbenchCases.map((glob) => (glob.startsWith("test/") ? `./${glob}` : glob));

    const setup = [
      ...workbenchBase,
      ...(testing ? [] : workbenchDefaults),
      ...workbenchFixtures,
    ].map((path) => (path.startsWith("/") ? `.${path}` : path));

    return [
      ...setup.map((path) => `import ${JSON.stringify(path)};`),
      'import { DevTools } from "@effect/ui-devtools";',
      `DevTools.attach({ fields: ${JSON.stringify(fields)}, panel: !new URLSearchParams(location.search).has("bare") });`,
      `void DevTools.workbench(import.meta.glob(${JSON.stringify(cases)}));`,
    ].join("\n");
  },
});

/**
 * A case page imports the entire catalog. Ship one script per page and keep themes opt-in.
 * Match the dev server's CSS semantics. Minification rewrites :dir(rtl) into :lang selectors,
 * which ignore a direction inherited from an ancestor with no language attribute.
 */
const componentBuild = {
  outDir: "../build/workbench-e2e",
  cssMinify: false,
  rolldownOptions: {
    input: {
      index: fileURLToPath(new URL("./workbench/index.html", import.meta.url)),
      calendar: fileURLToPath(import.meta.resolve("@fridgedoor/calendar/ui/default.css")),
      carousel: fileURLToPath(import.meta.resolve("@fridgedoor/components/carousel/default.css")),
      lightbox: fileURLToPath(import.meta.resolve("@fridgedoor/components/lightbox/default.css")),
    },
    output: {
      codeSplitting: { groups: [{ name: "cases", test: /\.[cm]?[tj]s$/ }] },
      assetFileNames: "assets/[name][extname]",
    },
  },
};

export default defineConfig(({ mode }) => {
  const testing = mode === "workbench-e2e";

  if (mode === "workbench-static" || testing) {
    return {
      root: fileURLToPath(new URL("./workbench", import.meta.url)),
      publicDir: "../public",
      ...(testing && { cacheDir: "../node_modules/.vite-workbench-e2e" }),
      plugins: [legacyLayer(), tailwindcss(), staticWorkbench(testing)],
      build: {
        emptyOutDir: true,
        ...(testing ? componentBuild : { outDir: "../dist-workbench" }),
      },
    };
  }

  return {
    cacheDir: mode === "verify" ? "node_modules/.vite-verify" : "node_modules/.vite",
    plugins: [
      legacyLayer(),
      tailwindcss(),
      DevToolsVite.plugin({
        port: mode === "verify" ? Number(process.env["VERIFY_DEVTOOLS_PORT"] ?? 4776) : undefined,
        dispatch: true,
        fields,
        workbench: {
          cases: workbenchCases.map((glob) => (glob.startsWith("test/") ? `/${glob}` : glob)),
          setup: [...workbenchBase, ...workbenchDefaults, ...workbenchFixtures],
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
