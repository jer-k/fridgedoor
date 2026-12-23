import { check, init } from "everystate";
import { expect, it } from "vitest";
import { configs, listsFingerprint, listsSpec, recordedFingerprints } from "./lists-spec.ts";

const mutations = [
  ["Items", "stale-item", "CurrentVersion"],
  ["Items", "revive-item", "ReservedItem"],
  ["Items", "revive-list", "ReservedList"],
  ["Items", "delete-nonempty", "EmptyDeletion"],
  ["Items", "publish-replay", "OncePublished"],
  ["Batches", "forget-receipt", "OriginalReceipt"],
  ["Batches", "partial-batch", "AtomicOrder"],
  ["Batches", "reverse-batch", "AtomicOrder"],
  ["Batches", "ignore-active", "SkipActive"],
  ["Aisles", "orphan-placement", "CompletePlacement"],
  ["Aisles", "couple-revisions", "IndependentRevisions"],
  ["Aisles", "ignore-catalog", "ReviewedDeletion"],
  ["Aisles", "revive-aisle", "ReservedAisle"],
  ["Order", "omit-order-distinct", "ExactAisleOrder"],
  ["Templates", "live-source-copy", "WholeSnapshot"],
  ["Templates", "truncate-save", "WholeSnapshot"],
  ["Templates", "revive-template", "ReservedTemplate"],
  ["Drafts", "allocate-retry", "SameAttempt"],
  ["Drafts", "drop-draft", "KeepDraft"],
  ["Drafts", "use-latest", "ShownToggle"],
] as const;

it.each(configs)(
  "%s exhausts the search",
  async (name) => {
    await init();
    const { result } = check(listsSpec(name));
    expect(result.status, JSON.stringify(result)).toBe("ok");
    expect(result.distinct).toBeGreaterThan(0);
    expect(result.queue).toBe(0);
  },
  120_000,
);

it.each(mutations)(
  "%s with %s violates only %s",
  async (name, broken, property) => {
    await init();
    const spec = listsSpec(name);
    const config = spec.config.replace('Broken = "none"', `Broken = "${broken}"`);
    const { result } = check({ ...spec, config });
    expect(result.status, JSON.stringify(result)).toBe("invariant");
    expect(result.name).toBe(property);
    expect(result.trace?.length).toBeGreaterThan(1);

    const remaining = config.split("\n").filter((line) => line !== `INVARIANT ${property}`);
    const { result: others } = check({ ...spec, config: remaining.join("\n") });
    expect(others.status, JSON.stringify(others)).toBe("ok");
    expect(others.queue).toBe(0);
  },
  120_000,
);

it("matches the shared-lists coverage fingerprint", () => {
  const expected = listsFingerprint();
  expect(
    recordedFingerprints(),
    `Review verify-shared-lists before recording ${expected}.`,
  ).toEqual([expected]);
});
