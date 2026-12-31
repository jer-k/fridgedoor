import { describe, expect, it } from "@effect/vitest";
import { check, init } from "everystate";
import {
  coverageFingerprint,
  coveredFiles,
  recordedFingerprints,
  wallIdleSpec,
} from "./wall-idle-return-spec.ts";

const properties = [
  "INVARIANT TypeOK",
  "INVARIANT NoIdleWhileBlocked",
  "INVARIANT StaleNeverWins",
  "INVARIANT WakeClears",
  "INVARIANT NightAndPhotoPriority",
  "INVARIANT SubscriptionsGated",
  "PROPERTY EventuallyIdle",
];

const only = (config: string, property: string) =>
  config
    .split("\n")
    .filter((line) => !properties.includes(line) || line.endsWith(` ${property}`))
    .join("\n");

describe("the wall idle model", () => {
  it.each(["Return", "Photos", "Lag"] as const)(
    "holds every property in %s",
    async (variant) => {
      await init();
      const spec = wallIdleSpec(variant);

      for (const property of properties) expect(spec.config).toContain(property);

      const { result } = check(spec);
      expect(result.status, JSON.stringify(result, null, 2)).toBe("ok");
      expect(result.distinct).toBeGreaterThan(0);
      expect(result.queue).toBe(0);
    },
    120_000,
  );

  it.each([
    ["type", "invariant", "TypeOK"],
    ["hold", "invariant", "NoIdleWhileBlocked"],
    ["blocked", "invariant", "NoIdleWhileBlocked"],
    ["invalidate", "invariant", "StaleNeverWins"],
    ["key", "invariant", "StaleNeverWins"],
    ["wake", "invariant", "WakeClears"],
    ["priority", "invariant", "NightAndPhotoPriority"],
    ["keys", "invariant-init", "SubscriptionsGated"],
    ["deadline", "liveness", "EventuallyIdle"],
  ] as const)(
    "Legacy = %s breaks %s %s",
    async (legacy, status, property) => {
      await init();
      const spec = wallIdleSpec("Lag");
      const before = 'Legacy = "none"';
      expect(spec.config).toContain(before);
      const config = only(spec.config.replace(before, `Legacy = "${legacy}"`), property);
      const { result } = check({ ...spec, config });
      expect(result.status, JSON.stringify(result, null, 2)).toBe(status);
      expect(result.name).toBe(property);
      expect(result.trace?.length).toBeGreaterThan(status === "invariant" ? 1 : 0);
    },
    120_000,
  );
});

describe("reminder wake", () => {
  it("exhausts the wake model", async () => {
    await init();
    const { result } = check(wallIdleSpec("WakeReminders"));
    expect(result.status, JSON.stringify(result)).toBe("ok");
    expect(result.queue).toBe(0);
  }, 120_000);

  it.each([
    ["drop-wake", "invariant", "WakesAllowed"],
    ["old-threshold", "invariant", "LateTimedWake"],
    ["wake-repeat", "invariant", "WakeOnce"],
    ["wake-stale", "invariant", "FreshRead"],
    ["wake-blocked", "invariant", "AllowedOnly"],
    ["no-redim", "liveness", "Redims"],
  ] as const)(
    "Broken = %s breaks %s %s",
    async (broken, status, property) => {
      await init();
      const spec = wallIdleSpec("WakeReminders");
      const config = spec.config.replace('Broken = "none"', `Broken = "${broken}"`);
      const { result } = check({ ...spec, config });
      expect(result.status, JSON.stringify(result)).toBe(status);
      expect(result.name).toBe(property);

      const remaining = config
        .split("\n")
        .filter((line) => !line.endsWith(` ${property}`))
        .join("\n");

      const { result: others } = check({ ...spec, config: remaining });
      expect(others.status, JSON.stringify(others)).toBe("ok");
      expect(others.queue).toBe(0);
    },
    120_000,
  );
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
        "Follow .agents/skills/verify-wall-idle-return/SKILL.md to re-confirm the coverage record, " +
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
