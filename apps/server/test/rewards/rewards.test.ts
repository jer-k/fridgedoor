import { check, init } from "everystate";
import { describe, expect, it } from "vitest";
import {
  configs,
  coverageFingerprint,
  coveredFiles,
  recordedFingerprints,
  rewardsSpec,
} from "./rewards-spec.ts";

const mutations = [
  ["Spending", "bad-type", "TypeOK"],
  ["Revision", "skip-revision", "ReviewBindsPurchase"],
  ["Revision", "reuse-version", "ReviewBindsPurchase"],
  ["Spending", "double", "NoDoubleSpend"],
  ["Spending", "overspend", "NoOverspend"],
  ["Spending", "lose-retry", "RetryReturnsOriginal"],
  ["Spending", "wrong-balance", "BalanceMatchesLedger"],
  ["Account", "inherit-goal", "IncarnationsIsolated"],
  ["Spending", "publish-rejection", "RejectionsAreAtomic"],
  ["Revision", "stale-goal", "GoalBindsReview"],
] as const;

describe("the reward ledger model", () => {
  it.each(configs)(
    "%s exhausts its search",
    async (config) => {
      await init();
      const { result } = check(rewardsSpec(config));
      expect(result.status, JSON.stringify(result)).toBe("ok");
      expect(result.distinct).toBeGreaterThan(0);
      expect(result.queue).toBe(0);
    },
    30_000,
  );

  it.each(mutations)(
    "%s with %s breaks only %s",
    async (config, broken, property) => {
      await init();
      const spec = rewardsSpec(config);
      const mutated = spec.config.replace('Broken = "none"', `Broken = "${broken}"`);
      const invariant = `INVARIANT ${property}`;
      const lines = mutated.split("\n");
      const { result } = check({ ...spec, config: mutated });
      expect(result.status, JSON.stringify(result)).toBe("invariant");
      expect(result.name).toBe(property);
      expect(result.trace?.length).toBeGreaterThan(1);

      const otherInvariants = lines.filter((line) => line !== invariant).join("\n");
      const others = check({ ...spec, config: otherInvariants }).result;
      expect(others.status, JSON.stringify(others)).toBe("ok");
      expect(others.queue).toBe(0);
    },
    30_000,
  );
});

it("matches the reward coverage fingerprint", () => {
  const fingerprint = coverageFingerprint();
  expect(
    recordedFingerprints(),
    `${coveredFiles.join(", ")} must match the model. Review .agents/skills/verify-rewards/SKILL.md before recording ${fingerprint}.`,
  ).toEqual([fingerprint]);
});
