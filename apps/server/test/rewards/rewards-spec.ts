import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const repository = resolve(import.meta.dirname, "../../../..");

const directory = resolve(repository, ".agents/skills/verify-rewards");

const root = "Rewards";

export const configs = ["Spending", "Revision", "Account"] as const;

export function rewardsSpec(config: (typeof configs)[number]) {
  return {
    root,
    modules: { [root]: readFileSync(resolve(directory, `${root}.tla`), "utf8") },
    config: readFileSync(resolve(directory, `${config}.cfg`), "utf8"),
  };
}

export const coveredFiles = [
  "apps/server/src/rewards/store.ts",
  "apps/server/src/rewards/write.ts",
  "apps/server/src/rewards/migration.ts",
  "apps/server/src/tasks/recognition.ts",
  "packages/domain/src/rewards.ts",
] as const;

export function coverageFingerprint() {
  const files = coveredFiles.map((path) => [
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
