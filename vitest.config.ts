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
          name: "@fridgedoor/carousel",
          root: "packages/carousel",
          include: ["test/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "@fridgedoor/dnd",
          root: "packages/dnd",
          include: ["test/**/*.test.ts"],
          environment: "happy-dom",
        },
      },
      {
        test: {
          name: "@fridgedoor/storybook",
          root: "packages/storybook",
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
