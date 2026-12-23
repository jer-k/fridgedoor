import { defineConfig } from "oxlint";

/**
 * Files that drew raw controls before the component library. Remove a file
 * when it converts. A test fails for an entry that no longer violates, so
 * the list only shrinks.
 */
export const rawControlFiles = [
  "apps/web/src/allowances/allowance-settings.ts",
  "apps/web/src/announcements/today-announcements.ts",
  "apps/web/src/app.ts",
  "apps/web/src/calendar/calendar-settings.ts",
  "apps/web/src/calendar/event-editor.ts",
  "apps/web/src/calendar/event-preparation-editor.ts",
  "apps/web/src/calendar/event-travel-editor.ts",
  "apps/web/src/calendar/ics-feed-setup.ts",
  "apps/web/src/calendar/jump-to-date.ts",
  "apps/web/src/calendar/month-view.ts",
  "apps/web/src/calendar/occurrence-details.ts",
  "apps/web/src/calendar/people-view.ts",
  "apps/web/src/calendar/schedule-review.ts",
  "apps/web/src/calendar/time-views.ts",
  "apps/web/src/components/agenda.ts",
  "apps/web/src/components/calendar-details.ts",
  "apps/web/src/components/chore-progress-card.ts",
  "apps/web/src/components/editor-dialog.ts",
  "apps/web/src/components/member-picker.ts",
  "apps/web/src/components/mini-month.ts",
  "apps/web/src/components/month-grid.ts",
  "apps/web/src/components/preparation-items.ts",
  "apps/web/src/components/time-grid.ts",
  "apps/web/src/components/underline-tabs.ts",
  "apps/web/src/components/view-switcher.ts",
  "apps/web/src/countdowns/countdown-settings.ts",
  "apps/web/src/display/appearance-settings.ts",
  "apps/web/src/display/display-settings.ts",
  "apps/web/src/display/night-schedule-settings.ts",
  "apps/web/src/display/pairing-settings.ts",
  "apps/web/src/display/screensaver-settings.ts",
  "apps/web/src/display/today-layout-editor.ts",
  "apps/web/src/household/household-settings.ts",
  "apps/web/src/household/household-time-zone-settings.ts",
  "apps/web/src/household/named-displays.ts",
  "apps/web/src/household/recognition-settings.ts",
  "apps/web/src/household/rewards-settings.ts",
  "apps/web/src/household/setup-summary.ts",
  "apps/web/src/kitchen-timers/kitchen-timers.ts",
  "apps/web/src/lists/list-items.ts",
  "apps/web/src/lists/list-templates-dialog.ts",
  "apps/web/src/lists/shared-list-panel.ts",
  "apps/web/src/lists/shopping-aisles.ts",
  "apps/web/src/meals/ingredient-review.ts",
  "apps/web/src/meals/meal-editor.ts",
  "apps/web/src/meals/recipe-fields.ts",
  "apps/web/src/meals/recipe-library.ts",
  "apps/web/src/meals/weekly-groceries.ts",
  "apps/web/src/pages/admin.ts",
  "apps/web/src/pages/calendar.ts",
  "apps/web/src/pages/lists.ts",
  "apps/web/src/pages/meals.ts",
  "apps/web/src/pages/settings.ts",
  "apps/web/src/pages/today.ts",
  "apps/web/src/reminders/reminder-inbox.ts",
  "apps/web/src/reminders/reminder-settings.ts",
  "apps/web/src/rewards/rewards-progress.ts",
  "apps/web/src/shell/app-shell.ts",
  "apps/web/src/tasks/editor-controls.ts",
  "apps/web/src/tasks/task-board.ts",
  "apps/web/src/tasks/task-editor.ts",
  "apps/web/src/tasks/task-routine.ts",
  "apps/web/src/tasks/task-streaks.ts",
  "apps/web/src/tasks/task-view-editor.ts",
  "apps/web/src/today/today-dashboard.ts",
  "apps/web/src/weather/weather-settings.ts",
];

/**
 * Files that imported kit controls before the component library. Remove a
 * file when it converts. A test fails for an entry that no longer violates,
 * so the list only shrinks.
 */
export const kitControlFiles = [
  "apps/web/src/announcements/today-announcements.ts",
  "apps/web/src/calendar/event-editor.ts",
  "apps/web/src/components/chore-progress-card.ts",
  "apps/web/src/components/date-navigator.ts",
  "apps/web/src/components/icon-button.ts",
  "apps/web/src/components/member-picker.ts",
  "apps/web/src/components/preparation-items.ts",
  "apps/web/src/components/underline-tabs.ts",
  "apps/web/src/components/view-switcher.ts",
  "apps/web/src/display/display-settings.ts",
  "apps/web/src/display/night-schedule-settings.ts",
  "apps/web/src/display/screensaver-settings.ts",
  "apps/web/src/kitchen-timers/kitchen-timers.ts",
];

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
      files: rawControlFiles,
      rules: {
        "fridgedoor/no-raw-controls": "off",
      },
    },
    {
      files: kitControlFiles,
      rules: {
        "fridgedoor/no-kit-controls": "off",
      },
    },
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
      files: [
        "apps/web/src/calendar/series-edit-validator.ts",
        "apps/web/test/calendar/event-draft.test.ts",
        "apps/web/test/recipes/draggable-week.cases.ts",
      ],
      rules: {
        "no-restricted-imports": [
          "error",
          { patterns: [{ regex: "^@fridgedoor/calendar/(?:sql|ics|caldav|testing)(?:/|$)" }] },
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
                group: ["@fridgedoor/**", "!@fridgedoor/storybook-effect-ui"],
              },
              { regex: "^(@effect/sql-|node:|effect/(sql|reactivity)(/|$)|/)" },
            ],
          },
        ],
      },
    },
    {
      files: ["packages/storybook-effect-ui/src/**/*.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          { patterns: [{ regex: "^(@fridgedoor/|@effect/sql-|effect/(sql|reactivity)(/|$)|/)" }] },
        ],
      },
    },
  ],
  rules: {
    "fridgedoor/no-arbitrary-tailwind": "error",
    "fridgedoor/no-inline-comments": "error",
    "fridgedoor/no-kit-controls": "error",
    "fridgedoor/no-library-restyle": "error",
    "fridgedoor/no-package-color-literals": "error",
    "fridgedoor/no-package-ui-imports": "error",
    "fridgedoor/no-raw-controls": "error",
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
