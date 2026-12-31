import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { conform, init, type Observation } from "everystate";
import { expect } from "vitest";

const root = resolve(import.meta.dirname, "../../../..");

const directory = resolve(root, ".agents/skills/verify-meals");

export const configs = {
  Writes: "MealWrites",
  Reference: "MealReference",
  Week: "WeekCommit",
  Dialog: "GroceryDialog",
} as const;

export function mealsSpec(name: keyof typeof configs) {
  const root = configs[name];

  return {
    root,
    modules: { [root]: readFileSync(resolve(directory, `${root}.tla`), "utf8") },
    config: readFileSync(resolve(directory, `${name}.cfg`), "utf8"),
  };
}

const covered = [
  "packages/calendar/src/model.ts",
  "packages/domain/src/dinners.ts",
  "apps/server/src/migrations/index.ts",
  "apps/server/src/dinners/api.ts",
  "apps/server/src/dinners/store.ts",
  "apps/server/src/dinners/groceries-migration.ts",
  "apps/server/src/dinners/groceries-service.ts",
  "apps/server/src/dinners/groceries-store.ts",
  "apps/server/src/lists/store.ts",
  "apps/web/src/domain/calendars/day-range.ts",
  "apps/web/src/domain/meals/recipe-draft.ts",
  "apps/web/src/meals/components/meal-draft.ts",
  "apps/web/src/meals/components/meal-editor.ts",
  "apps/web/src/meals/components/recipe-fields.ts",
  "apps/web/src/meals/components/recipe-library.ts",
  "apps/web/src/meals/components/recipe-page.ts",
  "apps/web/src/meals/components/weekly-groceries.ts",
  "apps/web/src/meals/components/ingredient-review.ts",
  "apps/web/src/pages/meals.ts",
  "apps/web/src/meals/queries/dinner-read-failed.ts",
  "apps/web/src/meals/queries/list-dinner-days.ts",
  "apps/web/src/meals/queries/get-dinner-day.ts",
  "apps/web/src/meals/queries/list-meals.ts",
  "apps/web/src/meals/queries/get-meal.ts",
  "apps/web/src/meals/queries/ingredient-read.ts",
  "apps/web/src/lists/queries/list-ingredient-destinations.ts",
  "apps/web/src/lists/queries/get-ingredient-destination.ts",
  "apps/web/src/meals/queries/get-ingredient-meal.ts",
  "apps/web/src/meals/queries/get-week-groceries.ts",
];

export function mealsFingerprint() {
  const files = covered.map((path) => [
    path,
    readFileSync(resolve(root, path), "utf8").replaceAll("\r\n", "\n"),
  ]);

  return `sha256:${createHash("sha256").update(JSON.stringify(files)).digest("hex")}`;
}

export function recordedFingerprints() {
  const skill = readFileSync(resolve(directory, "SKILL.md"), "utf8");

  return Array.from(
    skill.matchAll(/^\*\*Covered fingerprint:\*\* `(sha256:[0-9a-f]{64})`$/gm),
    (match) => match[1],
  );
}

export async function checkTrace(
  name: keyof typeof configs,
  trace: Observation[],
  line: number,
  corrupt: NonNullable<Observation["state"]>,
) {
  if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
  await init();
  const spec = mealsSpec(name);
  const result = conform({ ...spec, trace });
  expect(result.status, JSON.stringify(result, null, 2)).toBe("conforms");
  expect(result.matched).toBe(trace.length);

  const altered = trace.map((entry, index) =>
    index === line - 1 ? { ...entry, state: { ...entry.state, ...corrupt } } : entry,
  );

  const mismatch = conform({ ...spec, trace: altered });
  expect(mismatch.status, JSON.stringify(mismatch)).toBe("mismatch");
  expect(mismatch.line).toBe(line);
}
