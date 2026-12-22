import { check, init } from "everystate";
import { expect, it } from "vitest";
import { configs, mealsFingerprint, mealsSpec, recordedFingerprints } from "./meals-spec.ts";

const mutations = [
  ["Writes", "stale-write", "CurrentWrite"],
  ["Writes", "publish-replay", "WritePublication"],
  ["Reference", "read-before-delete", "ResolvedReference"],
  ["Week", "skip-review", "ReviewedState"],
  ["Week", "reverse-lines", "OrderedLines"],
  ["Week", "lose-receipt", "DurableReceipt"],
  ["Week", "accept-changed", "DurableReceipt"],
  ["Week", "strand-claim", "ReleasedClaim"],
  ["Week", "allow-excluded", "EligibleLines"],
  ["Week", "publish-commit-retry", "CommitPublication"],
  ["Dialog", "send-all", "ConfirmedPayload"],
  ["Dialog", "ignore-refresh", "ReviewAgain"],
  ["Dialog", "new-attempt", "SameAttempt"],
  ["Dialog", "carry-old-pantry", "SameMeaning"],
] as const;

// SAFETY: configs is a closed literal and Object.keys returns only its keys.
const names = Object.keys(configs) as Array<keyof typeof configs>;

it.each(names)(
  "%s exhausts the search",
  async (name) => {
    await init();
    const { result } = check(mealsSpec(name));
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
    const spec = mealsSpec(name);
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

it("matches the meal coverage fingerprint", () => {
  const expected = mealsFingerprint();
  expect(recordedFingerprints(), `Review verify-meals before recording ${expected}.`).toEqual([
    expected,
  ]);
});
