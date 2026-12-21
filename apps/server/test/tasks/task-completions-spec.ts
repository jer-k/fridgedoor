import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = "TaskCompletions";

const repository = resolve(import.meta.dirname, "../../../..");

const directory = resolve(repository, ".agents/skills/verify-task-completions");

export const configs = ["Guarded", "Mixed", "Cycles"] as const;

export function completionSpec(config: (typeof configs)[number]) {
  return {
    root,
    modules: { [root]: readFileSync(resolve(directory, `${root}.tla`), "utf8") },
    config: readFileSync(resolve(directory, `${config}.cfg`), "utf8"),
  };
}

export const coveredFiles = [
  "apps/server/src/tasks/store.ts",
  "apps/server/src/tasks/slot-revisions.ts",
  "apps/server/src/tasks/occurrences.ts",
  "apps/server/src/tasks/versioned.ts",
  "apps/server/src/tasks/api.ts",
  "apps/server/src/members/store.ts",
  "apps/server/src/changes/household-changes.ts",
  "apps/server/src/rewards/write.ts",
  "apps/server/src/departure-preparation/store.ts",
  "packages/domain/src/tasks.ts",
] as const;

/** Match the Carousel fingerprint format, including newline normalization and path order. */
export function coverageFingerprint(
  files: ReadonlyArray<readonly [path: string, contents: string]> = coveredFiles.map((path) => [
    path,
    readFileSync(resolve(repository, path), "utf8"),
  ]),
) {
  const normalized = files.map(([path, contents]) => [path, contents.replaceAll("\r\n", "\n")]);
  const digest = createHash("sha256").update(JSON.stringify(normalized)).digest("hex");

  return `sha256:${digest}`;
}

export function recordedFingerprints() {
  const skill = readFileSync(resolve(directory, "SKILL.md"), "utf8");

  return Array.from(
    skill.matchAll(/^\*\*Covered fingerprint:\*\* `(sha256:[0-9a-f]{64})`$/gm),
    (match) => match[1],
  );
}
