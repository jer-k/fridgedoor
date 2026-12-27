import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { conform, init, type Observation } from "everystate";
import { expect } from "vitest";

const repository = resolve(import.meta.dirname, "../../../..");

const directory = resolve(repository, ".agents/skills/verify-shared-lists");

export const configs = ["Items", "Batches", "Aisles", "Order", "Templates", "Drafts"] as const;

export function listsSpec(name: (typeof configs)[number]) {
  const root = `SharedList${name}`;

  return {
    root,
    modules: { [root]: readFileSync(resolve(directory, `${root}.tla`), "utf8") },
    config: readFileSync(resolve(directory, `${name}.cfg`), "utf8"),
  };
}

const covered = [
  "packages/domain/src/lists.ts",
  "apps/server/src/lists/api.ts",
  "apps/server/src/lists/store.ts",
  "apps/server/src/migrations/lists.ts",
  "apps/server/src/migrations/list-aisles.ts",
  "apps/web/src/lists/shared-list-panel.ts",
  "apps/web/src/lists/shopping-aisles.ts",
  "apps/web/src/lists/list-templates-dialog.ts",
  "apps/web/src/lists/list-items.ts",
  "apps/web/src/pages/lists.ts",
  "apps/web/src/queries/lists.ts",
  "apps/web/src/queries/list-templates.ts",
];

export function listsFingerprint() {
  const files = covered.map((path) => [
    path,
    readFileSync(resolve(repository, path), "utf8").replaceAll("\r\n", "\n"),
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
  name: (typeof configs)[number],
  trace: Observation[],
  line: number,
  corrupt: NonNullable<Observation["state"]>,
) {
  if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
  await init();
  const spec = listsSpec(name);
  const result = conform({ ...spec, trace });
  expect(result.status, JSON.stringify({ result, trace }, null, 2)).toBe("conforms");
  expect(result.matched).toBe(trace.length);

  const altered = trace.map((entry, index) =>
    index === line - 1 ? { ...entry, state: { ...entry.state, ...corrupt } } : entry,
  );

  const mismatch = conform({ ...spec, trace: altered });
  expect(mismatch.status, JSON.stringify(mismatch)).toBe("mismatch");
  expect(mismatch.line).toBe(line);
}
