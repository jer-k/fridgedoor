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
          name: "@fridgedoor/server",
          root: "apps/server",
          include: ["test/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "@fridgedoor/web",
          root: "apps/web",
          include: ["src/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "anti-slop",
          // Oxlint's RuleTester registers cases through Vitest's globals.
          globals: true,
          include: ["tools/oxlint/anti-slop/**/*.test.ts"],
        },
      },
    ],
  },
});
