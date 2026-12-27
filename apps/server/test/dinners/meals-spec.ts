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
  "apps/web/src/domain/day-range.ts",
  "apps/web/src/domain/recipe-draft.ts",
  "apps/web/src/meals/meal-draft.ts",
  "apps/web/src/meals/meal-editor.ts",
  "apps/web/src/meals/recipe-fields.ts",
  "apps/web/src/meals/recipe-library.ts",
  "apps/web/src/meals/recipe-page.ts",
  "apps/web/src/meals/weekly-groceries.ts",
  "apps/web/src/meals/ingredient-review.ts",
  "apps/web/src/pages/meals.ts",
  "apps/web/src/queries/dinners.ts",
  "apps/web/src/queries/ingredient-review.ts",
  "apps/web/src/queries/week-groceries.ts",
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
