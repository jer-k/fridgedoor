import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = "HouseholdChanges";

const repository = resolve(import.meta.dirname, "../../../../..");

const directory = resolve(repository, ".agents/skills/verify-household-changes");

export const configs = ["Delivery", "Reconnect", "BodyDelivery"] as const;

export function householdChangesSpec(config: (typeof configs)[number]) {
  return {
    root,
    modules: { [root]: readFileSync(resolve(directory, `${root}.tla`), "utf8") },
    config: readFileSync(resolve(directory, `${config}.cfg`), "utf8"),
  };
}

export const coveredFiles = [
  "apps/web/src/household-changes/services/household-changes.ts",
  "apps/web/src/countdowns/queries/list-countdowns.ts",
  "apps/web/src/api/queries/retry-failed-read.ts",
  "apps/server/src/changes/household-changes.ts",
  "apps/server/src/changes/api.ts",
  "packages/domain/src/changes.ts",
] as const;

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
