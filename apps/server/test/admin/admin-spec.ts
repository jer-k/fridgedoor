import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { conform, init, type Observation } from "everystate";
import { expect } from "vitest";

const repository = new URL("../../../../", import.meta.url);

const directory = new URL(".agents/skills/verify-admin-access/", repository);

export const configs = ["Gate", "Name"] as const;

export function adminSpec(name: (typeof configs)[number]) {
  const root = `Admin${name}`;

  return {
    root,
    modules: { [root]: readFileSync(new URL(`${root}.tla`, directory), "utf8") },
    config: readFileSync(new URL(`${name}.cfg`, directory), "utf8"),
  };
}

const covered = [
  "apps/server/src/admin/access.ts",
  "apps/server/src/admin/api.ts",
  "apps/server/src/admin/store.ts",
  "packages/domain/src/admin.ts",
  "apps/web/src/pages/admin.ts",
  "docs/admin.md",
];

export function adminFingerprint() {
  const files = covered.map((path) => [
    path,
    readFileSync(new URL(path, repository), "utf8").replaceAll("\r\n", "\n"),
  ]);

  return `sha256:${createHash("sha256").update(JSON.stringify(files)).digest("hex")}`;
}

export function recordedFingerprints() {
  const skill = readFileSync(new URL("SKILL.md", directory), "utf8");

  return Array.from(
    skill.matchAll(/^\*\*Covered fingerprint:\*\* `(sha256:[0-9a-f]{64})`$/gm),
    (match) => match[1],
  );
}

/**
 * Checks that the model allows the recorded trace, and rejects it once `line` is altered.
 * When only one state of the model can fit each line, pass a `limit` of 1. The checker then
 * skips a search for hints about the altered line, which can take over a second.
 */
export async function checkTrace(
  name: (typeof configs)[number],
  trace: Observation[],
  line: number,
  corrupt: NonNullable<Observation["state"]>,
  limit = 100_000,
) {
  if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
  await init();
  const spec = adminSpec(name);
  const result = conform({ ...spec, trace });
  expect(result.status, JSON.stringify({ result, trace }, null, 2)).toBe("conforms");
  expect(result.matched).toBe(trace.length);

  const altered = trace.map((entry, index) =>
    index === line - 1 ? { ...entry, state: { ...entry.state, ...corrupt } } : entry,
  );

  const mismatch = conform({ ...spec, trace: altered, limit });
  expect(mismatch.status, JSON.stringify(mismatch)).toBe("mismatch");
  expect(mismatch.line).toBe(line);
}
