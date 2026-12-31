import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const repository = resolve(import.meta.dirname, "../../../..");

const directory = resolve(repository, ".agents/skills/verify-allowances");

export const configs = {
  Race: "AllowanceLedger",
  Redo: "AllowanceLedger",
  Credit: "AllowanceLedger",
  History: "AllowanceLedger",
  Weekly: "AllowanceWeekly",
  Chore: "AllowanceChore",
  Dialog: "AllowanceDialog",
} as const;

export function allowanceSpec(config: keyof typeof configs) {
  const root = configs[config];

  return {
    root,
    modules: { [root]: readFileSync(resolve(directory, `${root}.tla`), "utf8") },
    config: readFileSync(resolve(directory, `${config}.cfg`), "utf8"),
  };
}

export const coveredFiles = [
  "packages/domain/src/allowances.ts",
  "apps/server/src/allowances/accounts.ts",
  "apps/server/src/allowances/api.ts",
  "apps/server/src/allowances/completion.ts",
  "apps/server/src/allowances/migration.ts",
  "apps/server/src/allowances/read.ts",
  "apps/server/src/allowances/removal.ts",
  "apps/server/src/allowances/store.ts",
  "apps/server/src/rewards/write.ts",
  "apps/server/src/changes/household-changes.ts",
  "apps/server/src/household-time-zone/store.ts",
  "apps/server/src/members/store.ts",
  "apps/server/src/tasks/recognition.ts",
  "apps/server/src/tasks/store.ts",
  "apps/web/src/allowances/components/allowance-settings.ts",
  "apps/web/src/domain/allowances/allowance-amount.ts",
  "apps/web/src/allowances/queries/allowance-read.ts",
  "apps/web/src/allowances/queries/list-allowances.ts",
  "apps/web/src/allowances/queries/review-allowances.ts",
  "apps/web/src/allowances/queries/allowance-history.ts",
] as const;

export function allowanceFingerprint() {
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
