import { describe, expect, it } from "@effect/vitest";
import { check, init } from "everystate";
import {
  configs,
  coverageFingerprint,
  coveredFiles,
  householdChangesSpec,
  recordedFingerprints,
} from "./household-changes-spec.ts";

const invariants = [
  "TypeOK",
  "ReadyAfterSubscribed",
  "NoSignalBeforeCommit",
  "CoalescingKeepsLatest",
  "BackoffBounded",
  "OneConnection",
];

const liveness = ["EventuallyFresh", "SilentLinkDetected"];

describe("the household changes model", () => {
  it.each(configs)(
    "checks all properties in %s",
    async (variant) => {
      await init();
      const spec = householdChangesSpec(variant);

      for (const property of invariants) expect(spec.config).toContain(`INVARIANT ${property}\n`);

      for (const property of liveness) expect(spec.config).toContain(`PROPERTY ${property}\n`);

      const { result } = check(spec);
      expect(result.status, JSON.stringify(result, null, 2)).toBe("ok");
      expect(result.distinct).toBeGreaterThan(0);
      expect(result.queue).toBe(0);
    },
    10_000,
  );

  it.each([
    ["Delivery", "type", "invariant-init", "TypeOK"],
    ["Delivery", "earlyReady", "invariant", "ReadyAfterSubscribed"],
    ["Delivery", "publishRollback", "invariant", "NoSignalBeforeCommit"],
    ["Delivery", "dropChange", "invariant", "CoalescingKeepsLatest"],
    ["Delivery", "duplicate", "invariant", "OneConnection"],
    ["Reconnect", "silenceResets", "invariant", "BackoffBounded"],
    ["Delivery", "noReadRetry", "liveness", "EventuallyFresh"],
    ["Delivery", "staleRead", "liveness", "EventuallyFresh"],
    ["Reconnect", "noHeaderTimeout", "liveness", "SilentLinkDetected"],
    ["Reconnect", "noBodyTimeout", "liveness", "SilentLinkDetected"],
    ["Reconnect", "noHeaderTimeout", "liveness", "EventuallyFresh"],
    ["Reconnect", "noBodyTimeout", "liveness", "EventuallyFresh"],
  ] as const)(
    "%s with %s breaks %s %s",
    async (variant, legacy, status, property) => {
      await init();
      const spec = householdChangesSpec(variant);
      const baseline = 'Legacy = "none"';
      expect(spec.config).toContain(baseline);

      const config = spec.config
        .replace(baseline, `Legacy = "${legacy}"`)
        .split("\n")
        .filter((line) => !/^(INVARIANT|PROPERTY) /u.test(line) || line.endsWith(` ${property}`))
        .join("\n");

      const { result } = check({ ...spec, config });
      expect(result.status, JSON.stringify(result, null, 2)).toBe(status);
      expect(result.name).toBe(property);
      expect(result.trace?.length).toBeGreaterThan(0);
    },
    10_000,
  );
});

describe("the coverage record", () => {
  it("matches the covered code", () => {
    const current = coverageFingerprint();
    expect(
      recordedFingerprints(),
      `${coveredFiles.join(", ")} changed since the last coverage review. ` +
        `Follow .agents/skills/verify-household-changes/SKILL.md and record ${current} after review.`,
    ).toEqual([current]);
  });

  it("changes when any covered file changes", () => {
    const files = coveredFiles.map((path) => [path, "contents"] as const);
    const fingerprint = coverageFingerprint(files);

    for (const [index] of files.entries()) {
      const changed = files.map(
        ([path, contents], at) => [path, at === index ? contents + " " : contents] as const,
      );

      expect(coverageFingerprint(changed)).not.toBe(fingerprint);
    }

    expect(coverageFingerprint(files.toReversed())).not.toBe(fingerprint);
  });
});
