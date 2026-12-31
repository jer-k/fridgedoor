import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { conform, init, type Observation } from "everystate";
import { expect } from "vitest";

const repository = resolve(import.meta.dirname, "../../../..");

const directory = resolve(repository, ".agents/skills/verify-display-pairing");

export const configs = {
  Link: "PairingLink",
  Expiry: "PairingLink",
  Attempts: "PairingAttempts",
  Capacity: "PairingAttempts",
  Browser: "PairingBrowser",
  StatusTimer: "PairingStatusTimer",
  View: "PairingView",
  Presence: "PairingPresence",
} as const;

export function pairingSpec(config: keyof typeof configs) {
  const root = configs[config];

  return {
    root,
    modules: { [root]: readFileSync(resolve(directory, `${root}.tla`), "utf8") },
    config: readFileSync(resolve(directory, `${config}.cfg`), "utf8"),
  };
}

const covered = [
  "packages/domain/src/display-pairing.ts",
  "apps/server/src/admin/access.ts",
  "apps/server/src/displays/pairing-api.ts",
  "apps/server/src/displays/pairing-migration.ts",
  "apps/server/src/displays/pairing-store.ts",
  "apps/server/src/displays/store.ts",
  "apps/web/src/displays/services/display-pairing.ts",
  "apps/web/src/displays/services/pairing-proof.ts",
  "apps/web/src/displays/components/pairing-settings.ts",
  "apps/web/src/displays/components/named-displays.ts",
];

export function pairingFingerprint() {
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
  config: keyof typeof configs,
  trace: Observation[],
  line: number,
  corrupt: NonNullable<Observation["state"]>,
) {
  if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
  await init();
  const spec = pairingSpec(config);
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
