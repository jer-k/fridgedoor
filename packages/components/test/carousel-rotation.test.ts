import { describe, expect, it } from "@effect/vitest";
import { check, init } from "everystate";
import {
  coverageFingerprint,
  coveredFiles,
  recordedFingerprints,
} from "./carousel-rotation-spec.ts";
import { rotationSpec } from "./carousel-rotation-spec.ts";

const properties = [
  "INVARIANT TypeOK",
  "INVARIANT OnlyUserStopsLatch",
  "INVARIANT NoAdvanceAfterUserStop",
  "INVARIANT NoAutoplayUnderReducedMotion",
  "INVARIANT NoRequestFromSystemHold",
  "PROPERTY EventuallyAdvances",
];

const only = (config: string, property: string) =>
  config
    .split("\n")
    .filter((line) => !properties.includes(line) || line.endsWith(` ${property}`))
    .join("\n");

describe("the rotation model", () => {
  it.each(["Accept", "Refuse", "Lag"] as const)(
    "holds every property with the %s consumer",
    async (consumer) => {
      await init();
      const spec = rotationSpec(consumer);

      for (const property of properties) expect(spec.config).toContain(property);

      const { result } = check(spec);
      expect(result.status, JSON.stringify(result, null, 2)).toBe("ok");
      expect(result.distinct).toBeGreaterThan(0);
      expect(result.queue).toBe(0);
    },
  );

  it.each([
    ["LegacyButton = FALSE", "LegacyButton = TRUE", "invariant", "NoAdvanceAfterUserStop"],
    ["LegacyButton = FALSE", "LegacyButton = TRUE", "invariant", "OnlyUserStopsLatch"],
    ["LegacyFocus = FALSE", "LegacyFocus = TRUE", "invariant", "NoAdvanceAfterUserStop"],
    ['LegacySystem = "none"', 'LegacySystem = "end"', "liveness", "EventuallyAdvances"],
    ['LegacySystem = "none"', 'LegacySystem = "end"', "invariant", "OnlyUserStopsLatch"],
    ['LegacySystem = "none"', 'LegacySystem = "end"', "invariant", "NoRequestFromSystemHold"],
    ['LegacySystem = "none"', 'LegacySystem = "reduced-motion"', "liveness", "EventuallyAdvances"],
    ['LegacySystem = "none"', 'LegacySystem = "request"', "invariant", "NoRequestFromSystemHold"],
    ["HonorReduced = TRUE", "HonorReduced = FALSE", "invariant", "NoAutoplayUnderReducedMotion"],
  ] as const)("%s → %s breaks %s %s", async (before, after, status, property) => {
    await init();
    const spec = rotationSpec("Refuse");
    expect(spec.config).toContain(before);
    const config = only(spec.config.replace(before, after), property);
    const { result } = check({ ...spec, config });
    expect(result.status, JSON.stringify(result, null, 2)).toBe(status);

    if (status === "invariant") expect(result.name).toBe(property);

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
        "Follow .agents/skills/verify-carousel-rotation/SKILL.md to re-confirm the coverage record, " +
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
