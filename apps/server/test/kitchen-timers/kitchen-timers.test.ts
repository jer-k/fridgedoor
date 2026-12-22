import { check, init } from "everystate";
import { describe, expect, it } from "vitest";
import {
  coverageFingerprint,
  coveredFiles,
  kitchenTimersSpec,
  recordedFingerprints,
} from "./kitchen-timers-spec.ts";

const configs = ["Lifecycle", "Race", "Projection", "Panel"] as const;

const mutations = [
  ["Lifecycle", "response-type", "TypeOK"],
  ["Race", "reuse-version", "VersionCommitsOnce"],
  ["Lifecycle", "lose-action-retry", "ExactRetrySucceeds"],
  ["Lifecycle", "lose-start-retry", "ExactRetrySucceeds"],
  ["Lifecycle", "extra-time", "TimeConserved"],
  ["Race", "pre-lock-clock", "ExpiryAtCommit"],
  ["Lifecycle", "hide-expired", "ExpiredRemainsVisible"],
  ["Lifecycle", "reuse-id", "RemovalIsPermanent"],
  ["Lifecycle", "publish-rejection", "PublicationIsAtomic"],
  ["Projection", "retain-idle-snapshot", "FreshDimSession"],
  ["Projection", "clear-after-failure", "GuardRequiresSuccessfulRead"],
  ["Projection", "skip-first-deadline", "EveryDeadlineSampled"],
  ["Projection", "clamp-early-wake", "EveryDeadlineSampled"],
  ["Projection", "receive-anchor", "LatencyBound"],
  ["Projection", "accept-old-sample", "EveryDeadlineSampled"],
  ["Panel", "allow-unsettled", "ActionBindsReview"],
  ["Panel", "change-retry", "RetryPreservesRequest"],
] as const;

describe("the kitchen timer models", () => {
  it.each(configs)(
    "%s exhausts its search",
    async (config) => {
      await init();
      const { result } = check(kitchenTimersSpec(config));
      expect(result.status, JSON.stringify(result)).toBe("ok");
      expect(result.distinct).toBeGreaterThan(0);
      expect(result.queue).toBe(0);
    },
    45_000,
  );

  it.each(mutations)(
    "%s with %s breaks only %s",
    async (config, broken, property) => {
      await init();
      const spec = kitchenTimersSpec(config);
      const mutated = spec.config.replace('Broken = "none"', `Broken = "${broken}"`);
      const { result } = check({ ...spec, config: mutated });
      expect(result.status, JSON.stringify(result)).toBe("invariant");
      expect(result.name).toBe(property);
      expect(result.trace?.length).toBeGreaterThan(1);

      const others = check({
        ...spec,
        config: mutated
          .split("\n")
          .filter((line) => line !== `INVARIANT ${property}`)
          .join("\n"),
      }).result;

      expect(others.status, JSON.stringify(others)).toBe("ok");
      expect(others.queue).toBe(0);
    },
    45_000,
  );
});

it("matches the kitchen timer coverage fingerprint", () => {
  const fingerprint = coverageFingerprint();
  expect(
    recordedFingerprints(),
    `${coveredFiles.join(", ")} must match the model. Review .agents/skills/verify-kitchen-timers/SKILL.md before recording ${fingerprint}.`,
  ).toEqual([fingerprint]);
});
