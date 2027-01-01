import { fileURLToPath } from "node:url";
import { defaultExclude, defineConfig } from "vitest/config";

const headlessUi = {
  isolate: false,
  pool: "threads",
  setupFiles: fileURLToPath(new URL("./test/support/require-headless-ui.ts", import.meta.url)),
} as const;

const sceneAndStoryTests = "test/**/*.{scene,story}.test.ts";

const calendarUiTests = [
  "test/ui/**/!(month.play).test.ts",
  "test/*.{play,scene,story}.test.ts",
  "test/!(ui)/**/*.{play,scene,story}.test.ts",
];

const componentUiTests = [
  sceneAndStoryTests,
  "test/**/!(carousel-rotation|dashboard-grid|idle-detector|marquee|overflow-group|pull-to-refresh|ticker).play.test.ts",
];

const webUiTests = [
  sceneAndStoryTests,
  "test/**/!(demo-screensaver|display-settings|draggable-week|home|month-view|paged-month|paged-week|reminder-inbox|rewards-settings|today-dashboard-focus|time-views|wall-idle-return).play.test.ts",
];

const regularTests = { env: { FRIDGEDOOR_VERIFY_MODEL: "" } };

const modelTests = {
  "apps/server": [
    "test/**/*{.model,-model}.test.ts",
    "test/**/*.fingerprint.test.ts",
    "test/allowances/allowances.test.ts",
    "test/kitchen-timers/kitchen-timers.test.ts",
    "test/lists/lists.test.ts",
    "test/reminders/reminders.test.ts",
    "test/rewards/rewards.test.ts",
    "test/tasks/task-completions.test.ts",
  ],
  "apps/web": [
    "test/**/*{.model,-model}.test.ts",
    "test/components/app-shell/wall-idle-return.test.ts",
  ],
  "packages/components": ["test/carousel-rotation.test.ts"],
};

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "@fridgedoor/schedule-scan",
          root: "experiments/schedule-scan",
          include: ["test/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "@fridgedoor/domain",
          root: "packages/domain",
          include: ["test/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "@fridgedoor/calendar",
          root: "packages/calendar",
          include: ["test/**/*.test.ts"],
          exclude: [...defaultExclude, ...calendarUiTests],
        },
      },
      {
        test: {
          name: "@fridgedoor/calendar-ui",
          root: "packages/calendar",
          include: calendarUiTests,
          ...headlessUi,
        },
      },
      {
        test: {
          name: "@fridgedoor/components",
          ...regularTests,
          root: "packages/components",
          include: ["test/**/*.test.ts"],
          exclude: [...defaultExclude, ...componentUiTests, ...modelTests["packages/components"]],
        },
      },
      {
        test: {
          name: "@fridgedoor/components-ui",
          ...regularTests,
          root: "packages/components",
          include: componentUiTests,
          ...headlessUi,
        },
      },
      {
        test: {
          name: "@fridgedoor/storybook-effect-ui",
          root: "packages/storybook-effect-ui",
          include: ["test/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "@fridgedoor/mcp",
          root: "apps/mcp",
          include: ["test/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "@fridgedoor/server",
          ...regularTests,
          root: "apps/server",
          include: ["test/**/*.test.ts"],
          exclude: [...defaultExclude, ...modelTests["apps/server"]],
        },
      },
      {
        test: {
          name: "@fridgedoor/web",
          ...regularTests,
          root: "apps/web",
          include: ["test/**/*.test.ts"],
          exclude: [...defaultExclude, ...webUiTests, ...modelTests["apps/web"]],
        },
      },
      {
        test: {
          name: "@fridgedoor/web-ui",
          ...regularTests,
          root: "apps/web",
          include: webUiTests,
          ...headlessUi,
        },
      },
      {
        test: {
          name: "fridgedoor-lint",
          globals: true,
          include: ["tools/oxlint/fridgedoor/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "anti-slop",
          globals: true,
          include: [
            "tools/oxlint/anti-slop/**/*.test.ts",
            "test/support/require-readable-spacing-cli.test.ts",
          ],
          exclude: [
            ...defaultExclude,
            "tools/oxlint/anti-slop/rules/require-readable-spacing-cli.test.ts",
          ],
        },
      },
    ],
  },
});
