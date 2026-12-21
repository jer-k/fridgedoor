import { describe, expect, it } from "@effect/vitest";
import { check, init } from "everystate";
import {
  checkNatively,
  configs,
  coverageFingerprint,
  coveredFiles,
  recordedFingerprints,
  schedulerSpec,
} from "./sync-scheduler-spec.ts";

const properties = [
  "INVARIANT TypeOK",
  "INVARIANT OnePollPerCalendar",
  "INVARIANT BoundedConcurrency",
  "INVARIANT RechecksDue",
  "INVARIANT HonorsRetry",
  "INVARIANT OldestEligibleFirst",
  "INVARIANT AlarmCovered",
  "INVARIANT QueryFailureWakes",
  "PROPERTY EventuallyPolled",
];

const only = (config: string, property: string) =>
  config
    .split("\n")
    .filter((line) => !properties.includes(line) || line.endsWith(` ${property}`))
    .join("\n");

describe("the sync scheduler model", () => {
  it.each(configs)(
    "checks every safety and liveness property in %s",
    async (name) => {
      const spec = schedulerSpec(name);

      for (const property of properties) expect(spec.config).toContain(property);

      const result = await checkNatively(name);
      expect(result.status, JSON.stringify(result, null, 2)).toBe("ok");
      expect(result.distinct).toBeGreaterThan(0);
      expect(result.queue).toBe(0);
    },
    180_000,
  );

  it.each([
    ["Node", "type", "invariant", "TypeOK"],
    ["Node", "duplicate", "invariant", "OnePollPerCalendar"],
    ["Node", "cap", "invariant", "BoundedConcurrency"],
    ["Node", "recheck", "invariant", "RechecksDue"],
    ["Node", "retry", "invariant", "HonorsRetry"],
    ["Node", "order", "invariant", "OldestEligibleFirst"],
    ["Node", "source", "liveness", "EventuallyPolled"],
    ["Cloudflare", "source", "liveness", "EventuallyPolled"],
    ["Cloudflare", "truncate", "invariant", "AlarmCovered"],
    ["CloudflareIdle", "gate", "invariant", "AlarmCovered"],
    ["CloudflareStep", "finally", "invariant", "AlarmCovered"],
    ["CloudflareQuery", "query", "invariant", "QueryFailureWakes"],
    ["CloudflareDefect", "query", "invariant", "QueryFailureWakes"],
    ["CloudflareIdle", "skip", "liveness", "EventuallyPolled"],
  ] as const)("%s with Legacy = %s breaks %s %s", async (name, legacy, status, property) => {
    await init();
    const spec = schedulerSpec(name);
    expect(spec.config).toContain('Legacy = "none"');
    const config = only(spec.config.replace('Legacy = "none"', `Legacy = "${legacy}"`), property);
    const { result } = check({ ...spec, config });
    expect(result.status, JSON.stringify(result, null, 2)).toBe(status);
    expect(result.name).toBe(property);
    expect(result.trace?.length).toBeGreaterThan(1);
  });
});

describe("the coverage record", () => {
  it("matches the covered code", () => {
    const current = coverageFingerprint();
    const recorded = recordedFingerprints();

    expect(recorded, "SKILL.md must record exactly one **Covered fingerprint:** line").toHaveLength(
      1,
    );

    expect(
      recorded[0],
      `${coveredFiles.join(", ")} changed since the model was last confirmed against them. ` +
        "Follow .agents/skills/verify-sync-scheduler/SKILL.md to re-confirm the coverage record, " +
        `then record ${current} as the covered fingerprint.`,
    ).toBe(current);
  });

  it("changes when any covered file changes", () => {
    const files = coveredFiles.map((path) => [path, "contents"] as const);
    const fingerprint = coverageFingerprint(files);

    for (const [index] of files.entries()) {
      const edited = files.map(([path, contents], at) =>
        at === index ? ([path, contents + " "] as const) : ([path, contents] as const),
      );

      expect(coverageFingerprint(edited)).not.toBe(fingerprint);
    }

    expect(coverageFingerprint(files.toReversed())).not.toBe(fingerprint);

    const [first, second] = coveredFiles;

    expect(
      coverageFingerprint([
        [first, `x\0${second}\0y`],
        [second, "z"],
      ]),
    ).not.toBe(
      coverageFingerprint([
        [first, "x"],
        [second, `y\0${second}\0z`],
      ]),
    );
  });
});
