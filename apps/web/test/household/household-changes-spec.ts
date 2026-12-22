import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = "HouseholdChanges";

const repository = resolve(import.meta.dirname, "../../../..");

const directory = resolve(repository, ".agents/skills/verify-household-changes");

/** Configurations checked by the suite. */
export const configs = ["Delivery", "Reconnect", "BodyDelivery"] as const;

/** Load the household changes model and the named configuration. */
export function householdChangesSpec(config: (typeof configs)[number]) {
  return {
    root,
    modules: { [root]: readFileSync(resolve(directory, `${root}.tla`), "utf8") },
    config: readFileSync(resolve(directory, `${config}.cfg`), "utf8"),
  };
}

/** The repository paths described by the coverage record. */
export const coveredFiles = [
  "apps/web/src/services/household-changes.ts",
  "apps/web/src/queries/countdowns.ts",
  "apps/web/src/queries/retry-failed-read.ts",
  "apps/server/src/changes/household-changes.ts",
  "apps/server/src/changes/api.ts",
  "packages/domain/src/changes.ts",
] as const;

/**
 * Fingerprint the covered files: a SHA-256 over the JSON array of each path
 * and its contents, in order, with CRLF line endings read as LF. It depends
 * only on the files, so it survives squash merges and rebases, and any edit
 * to a covered file changes it.
 */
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

/** Every fingerprint recorded in the skill's coverage record. A valid record has exactly one. */
export function recordedFingerprints() {
  const skill = readFileSync(resolve(directory, "SKILL.md"), "utf8");

  return Array.from(
    skill.matchAll(/^\*\*Covered fingerprint:\*\* `(sha256:[0-9a-f]{64})`$/gm),
    (match) => match[1],
  );
}
