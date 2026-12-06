import { defineConfig } from "oxlint";

export default defineConfig({
  categories: {
    correctness: "error",
  },
  ignorePatterns: [
    ".agent/**",
    ".agents/**",
    "!.agents/skills/verify-component/scripts/**",
    ".claude/**",
    ".codex/**",
    ".continue/**",
    ".cursor/**",
    ".gemini/**",
    ".opencode/**",
    ".pi/**",
    ".roo/**",
    ".zed/**",
    ".windsurf/**",
    "**/build/**",
    "**/coverage/**",
    "**/dist/**",
    "playwright-report/**",
    "test-results/**",
    "tools/oxlint/anti-slop/**",
  ],
  jsPlugins: [
    { name: "fridgedoor", specifier: "./tools/oxlint/fridgedoor/index.ts" },
    { name: "anti-slop", specifier: "./tools/oxlint/anti-slop/index.ts" },
    {
      name: "anti-slop-effect",
      specifier: "./tools/oxlint/anti-slop/effect/index.ts",
    },
  ],
  overrides: [
    {
      files: ["**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
      rules: {
        "unicorn/filename-case": ["error", { case: "kebabCase", multipleFileExtensions: false }],
      },
    },
    {
      files: [".agents/skills/verify-component/scripts/common.ts"],
      rules: {
        "anti-slop/no-unknown-parameters": "off",
      },
    },
    {
      files: ["packages/*/src/**"],
      rules: {
        "fridgedoor/require-export-jsdoc": "error",
      },
    },
    {
      files: ["packages/domain/**", "apps/web/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                regex: "^@fridgedoor/calendar(?:$|/(?:sql|ics|caldav|testing)(?:/|$))",
                message: "Use the calendar model, layout, or UI subpath in the domain and browser.",
              },
            ],
          },
        ],
      },
    },
    {
      files: ["packages/calendar/src/**/*.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                regex:
                  "^(@fridgedoor/|@effect/sql-|node:|effect/(sql|reactivity|ui)(/|$)|@effect/ui-devtools(/|$)|/)|(^|/)\\.\\.(/|$)",
              },
            ],
          },
        ],
      },
    },
    {
      files: ["packages/calendar/src/sql/**/*.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                regex:
                  "^(@fridgedoor/|@effect/sql-|node:|effect/ui(/|$)|@effect/ui-devtools(/|$)|/)|(^|/)\\.\\./\\.\\.(/|$)",
              },
            ],
          },
        ],
      },
    },
    {
      files: ["packages/calendar/src/ui/**/*.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                regex:
                  "^(@fridgedoor/|@effect/sql-|node:|effect/(sql|reactivity)(/|$)|/)|(^|/)\\.\\./\\.\\.(/|$)",
              },
            ],
          },
        ],
      },
    },
    {
      files: ["packages/calendar/test/**/*.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          { patterns: [{ regex: "^(@fridgedoor/|effect/ui|@effect/ui-devtools(/|$)|/)" }] },
        ],
      },
    },
    {
      files: ["packages/calendar/test/ui/**/*.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              { regex: "^(@fridgedoor/|@effect/sql-|node:|effect/(sql|reactivity)(/|$)|/)" },
            ],
          },
        ],
      },
    },
    {
      files: ["packages/calendar/test/**/*.stories.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                group: [
                  "@fridgedoor/**",
                  "!@fridgedoor/storybook",
                  "!@fridgedoor/components/pager",
                ],
              },
              { regex: "^(@effect/sql-|node:|effect/(sql|reactivity)(/|$)|/)" },
            ],
          },
        ],
      },
    },
    {
      files: ["packages/storybook/src/**/*.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          { patterns: [{ regex: "^(@fridgedoor/|@effect/sql-|effect/(sql|reactivity)(/|$)|/)" }] },
        ],
      },
    },
    {
      files: [
        "packages/calendar/test/ui/month-pager.cases.ts",
        "packages/calendar/test/ui/time-grid.cases.ts",
      ],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              { group: ["@fridgedoor/**", "!@fridgedoor/components/pager"] },
              { regex: "^(@effect/sql-|node:|effect/(sql|reactivity)(/|$)|/)" },
            ],
          },
        ],
      },
    },
  ],
  rules: {
    "fridgedoor/no-inline-comments": "error",
    "oxc/no-accumulating-spread": "error",
    "anti-slop/no-array-filter-map": "error",
    "anti-slop/no-reduce-accumulator-copy": "error",
    "anti-slop/no-chained-type-assertions": "error",
    "anti-slop/no-conditional-empty-object-spread": "error",
    "anti-slop/no-known-value-widening": "error",
    "anti-slop/no-module-mocking": "error",
    "anti-slop/no-object-parameters": "error",
    "anti-slop/no-reflect-apply": "error",
    "anti-slop/no-reflect-get": "error",
    "anti-slop/no-runtime-typeof": "error",
    "anti-slop/no-shape-in-symbol-names": "error",
    "anti-slop/no-unknown-parameters": "error",
    "anti-slop/no-unknown-returns": "error",
    "anti-slop/no-unknown-type-aliases": "error",
    "anti-slop/no-unsafe-dictionary-type": "error",
    "anti-slop/no-widen-then-assert": "error",
    "anti-slop/require-readable-spacing": "error",
    "anti-slop/require-safety-comment-for-type-assertion": "error",
    "anti-slop-effect/no-manual-effect-error-tag": "error",
    "anti-slop-effect/no-manual-tag-comparison": "error",
    "anti-slop-effect/no-manual-tagged-construction": "error",
    "anti-slop-effect/no-service-constructor-imports": "error",
    "anti-slop-effect/prefer-effect-match": "error",
  },
});
