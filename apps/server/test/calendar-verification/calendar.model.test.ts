import { expect, it } from "@effect/vitest";
import { check, init } from "everystate";
import { fingerprint, recorded, models, spec } from "./calendar-spec.ts";

const brokenCases = [
  ["Delivery", "lost-delete", "RetainUnknownRemoval"],
  ["Mirror", "skip", "Reappears"],
  ["Access", "disable", "NoRejectedMutation"],
  ["Following", "truncate", "KeepEnd"],
  ["Series", "resize", "OnlyRequestedLength"],
  ["Following", "overlap", "NoOverlap"],
  ["Following", "restore", "NoRevival"],
  ["Following", "discard", "KeepMove"],
  ["Following", "reuse", "DistinctUid"],
  ["Access", "ineligible", "Permission"],
  ["Mirror", "calendar", "RejectStale"],
  ["Mirror", "cursor", "RejectStale"],
  ["Mirror", "wipe", "SnapshotAndDelta"],
  ["Mirror", "retain", "SnapshotAndDelta"],
  ["Mirror", "churn", "ContentRevision"],
  ["Access", "admin", "Permission"],
  ["Access", "leak", "Isolated"],
  ["Access", "carry", "Revoked"],
  ["Access", "role", "Permission"],
  ["Access", "scope", "Permission"],
  ["Access", "bypass", "Permission"],
  ["Access", "stale", "ReviewedLink"],
  ["Access", "target", "ReviewedLink"],
  ["Delivery", "duplicate", "SingleInsert"],
  ["Delivery", "receipt", "MatchingReceipt"],
  ["Delivery", "etag", "NoLostUpdate"],
  ["Delivery", "version", "NoLostUpdate"],
  ["Delivery", "drop", "Converges"],
  ["Delivery", "unlock", "RetainDraft"],
  ["Series", "wrong", "SingleSlot"],
  ["Series", "stale", "Conditional"],
  ["Series", "erase", "KeepExceptions"],
  ["Series", "edge", "HalfOpen"],
  ["Series", "duplicate", "HalfOpen"],
  ["Series", "resurrect", "HalfOpen"],
] as const;

it.each(models)("%s exhausts its reachable states", async (name) => {
  await init();
  const source = spec(name);

  const properties = source.config
    .split("\n")
    .values()
    .filter((line) => /^(INVARIANT|PROPERTY) /u.test(line))
    .map((line) => line.split(" ")[1]);

  expect(new Set(properties)).toEqual(
    new Set(
      brokenCases
        .values()
        .filter(([model]) => model === name)
        .map(([, , rule]) => rule),
    ),
  );
  const { result } = check(source);
  expect(result.status, JSON.stringify(result)).toBe("ok");
  expect(result.distinct).toBeGreaterThan(1);
  expect(result.queue).toBe(0);
});

it.each(brokenCases)("%s injected fault %s breaks %s", async (name, fault, property) => {
  await init();
  const source = spec(name);
  const config = source.config.replace('Broken = "none"', 'Broken = "' + fault + '"');
  const { result } = check({ ...source, config });
  expect(result.status, JSON.stringify(result)).toBe(
    property === "Converges" ? "liveness" : "invariant",
  );
  expect(result.name).toBe(property);
  expect(result.trace?.length).toBeGreaterThan(1);
});

it("binds the calendar models and replay review to the covered sources", () => {
  expect(recorded()).toEqual([fingerprint()]);
});
