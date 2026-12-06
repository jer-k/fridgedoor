import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    passWithNoTests: true,
    projects: [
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
        },
      },
      {
        test: {
          name: "@fridgedoor/components",
          root: "packages/components",
          include: ["test/**/*.test.ts"],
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
          name: "@fridgedoor/server",
          root: "apps/server",
          include: ["test/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "@fridgedoor/web",
          root: "apps/web",
          include: ["test/**/*.test.ts"],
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
          include: ["tools/oxlint/anti-slop/**/*.test.ts"],
        },
      },
    ],
  },
});
