import { check, init } from "everystate";
import { describe, expect, it } from "vitest";
import {
  allowanceFingerprint,
  allowanceSpec,
  configs,
  coveredFiles,
  recordedFingerprints,
} from "./allowances-spec.ts";

const mutations = [
  ["Race", "wrong-receipt", "Balances"],
  ["Race", "double-earning", "EarningOnce"],
  ["Race", "ignore-review", "ReviewedPosting"],
  ["Redo", "ignore-completion", "ReviewedPosting"],
  ["Race", "lose-retry", "OriginalReceipt"],
  ["History", "omit-offset", "LinkedAdjustments"],
  ["Race", "remove-unsettled", "SafeLifetimes"],
  ["Race", "publish-rejection", "AtomicPublication"],
  ["Weekly", "edit-open-week", "WeeklyEarnings"],
  ["Weekly", "ignore-zone-lock", "WeeklyReview"],
  ["Chore", "reprice", "ChoreSnapshot"],
  ["Chore", "drop-task-offer", "TaskLifetime"],
  ["Chore", "disable-pending-bonus", "PendingBonusEnabled"],
  ["Dialog", "send-refetch", "DialogBindsReview"],
  ["Dialog", "change-retry", "DialogRetry"],
  ["Dialog", "reuse-request", "FreshRequest"],
] as const;

describe("the allowance model", () => {
  // SAFETY: configs is a closed object literal and Object.keys returns only its keys.
  const names = Object.keys(configs) as Array<keyof typeof configs>;

  it.each(names)(
    "%s exhausts its search",
    async (config) => {
      await init();
      const { result } = check(allowanceSpec(config));
      expect(result.status, JSON.stringify(result)).toBe("ok");
      expect(result.distinct).toBeGreaterThan(0);
      expect(result.queue).toBe(0);
    },
    120_000,
  );

  it.each(mutations)(
    "%s with %s breaks only %s",
    async (config, broken, property) => {
      await init();
      const spec = allowanceSpec(config);
      const mutated = spec.config.replace('Broken = "none"', `Broken = "${broken}"`);
      const { result } = check({ ...spec, config: mutated });
      expect(result.status, JSON.stringify(result)).toBe("invariant");
      expect(result.name).toBe(property);
      expect(result.trace?.length).toBeGreaterThan(1);

      const remaining = mutated.split("\n").filter((line) => line !== `INVARIANT ${property}`);
      const { result: others } = check({ ...spec, config: remaining.join("\n") });
      expect(others.status, JSON.stringify(others)).toBe("ok");
      expect(others.queue).toBe(0);
    },
    120_000,
  );
});

it("matches the allowance coverage fingerprint", () => {
  const expected = allowanceFingerprint();
  expect(
    recordedFingerprints(),
    `${coveredFiles.join(", ")} changed. Review verify-allowances before recording ${expected}.`,
  ).toEqual([expected]);
});
