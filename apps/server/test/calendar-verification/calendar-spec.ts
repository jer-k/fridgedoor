import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { conform, init, type Observation } from "everystate";
import { expect } from "@effect/vitest";

const repository = new URL("../../../../", import.meta.url);

const directory = new URL(".agents/skills/verify-calendar/", repository);

export const models = ["Access", "Delivery", "Series", "Mirror", "Following"] as const;

type Model = (typeof models)[number];

export function spec(root: Model) {
  return {
    root,
    modules: { [root]: readFileSync(new URL(root + ".tla", directory), "utf8") },
    config: readFileSync(new URL(root + ".cfg", directory), "utf8"),
  };
}

export async function replay(
  model: Model,
  trace: Observation[],
  line: number,
  corrupt: NonNullable<Observation["state"]>,
) {
  if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
  await init();
  const source = spec(model);
  const result = conform({ ...source, trace });
  expect(result.status, JSON.stringify({ result, trace })).toBe("conforms");
  expect(result.matched).toBe(trace.length);

  const altered = trace.map((step, i) =>
    i === line - 1 ? { ...step, state: { ...step.state, ...corrupt } } : step,
  );

  const mismatch = conform({ ...source, trace: altered });
  expect(mismatch.status, JSON.stringify(mismatch)).toBe("mismatch");
  expect(mismatch.line).toBe(line);
}

const covered = [
  "apps/server/src/calendars/api.ts",
  "apps/server/src/calendars/store.ts",
  "apps/server/src/feeds/google-appointment.ts",
  "apps/server/src/feeds/google-calendars.ts",
  "packages/domain/src/calendar.ts",
  "packages/calendar/src/google-api.ts",
  "packages/calendar/src/google-events.ts",
  "packages/calendar/src/google-sync.ts",
  "packages/calendar/src/edits.ts",
  "packages/calendar/src/sql/index.ts",
  "packages/calendar/src/caldav-sync.ts",
  "packages/calendar/src/sync.ts",
  "packages/calendar/src/recurrence.ts",
];

export function fingerprint() {
  const files = covered.map((path) => [
    path,
    readFileSync(new URL(path, repository), "utf8").replaceAll("\r\n", "\n"),
  ]);

  return "sha256:" + createHash("sha256").update(JSON.stringify(files)).digest("hex");
}

export function recorded() {
  const skill = readFileSync(new URL("SKILL.md", directory), "utf8");

  return Array.from(
    skill.matchAll(/^\*\*Covered fingerprint:\*\* `(sha256:[0-9a-f]{64})`$/gm),
    (match) => match[1],
  );
}
