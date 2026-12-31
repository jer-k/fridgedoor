import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { conform, init, type Observation } from "everystate";
import { expect } from "vitest";

const repository = resolve(import.meta.dirname, "../../../..");

const directory = resolve(repository, ".agents/skills/verify-departure-checklists");

export const configs = ["Links", "Lifecycle", "Completion", "Locks", "Web"] as const;

export function departureSpec(name: (typeof configs)[number]) {
  const root = `Departure${name}`;

  return {
    root,
    modules: { [root]: readFileSync(resolve(directory, `${root}.tla`), "utf8") },
    config: readFileSync(resolve(directory, `${name}.cfg`), "utf8"),
  };
}

const covered = [
  "packages/domain/src/departure-preparation.ts",
  "packages/domain/src/calendar.ts",
  "packages/calendar/src/sql/index.ts",
  "apps/server/src/departure-preparation/api.ts",
  "apps/server/src/departure-preparation/links.ts",
  "apps/server/src/departure-preparation/store.ts",
  "apps/server/src/calendars/service.ts",
  "apps/server/src/calendars/store.ts",
  "apps/server/src/travel/service.ts",
  "apps/server/src/travel/cleanup.ts",
  "apps/server/src/tasks/store.ts",
  "apps/server/src/members/store.ts",
  "apps/server/src/household-time-zone/store.ts",
  "apps/server/src/migrations/index.ts",
  "apps/server/src/rewards/write.ts",
  "apps/server/src/changes/household-changes.ts",
  "apps/web/src/calendars/components/event-preparation-editor.ts",
  "apps/web/src/calendars/components/schedule-review.ts",
  "apps/web/src/calendars/components/preparation-items.ts",
  "apps/web/src/today/components/today-departure.ts",
  "apps/web/src/today/components/today-dashboard.ts",
  "apps/web/src/calendars/queries/get-departure-preparation.ts",
  "apps/web/src/calendars/queries/list-preparation-choices.ts",
  "apps/web/src/calendars/queries/list-departure-preparation.ts",
];

export function departureFingerprint() {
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
  const spec = departureSpec(name);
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
