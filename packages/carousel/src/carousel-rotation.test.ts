import { describe, expect, it } from "@effect/vitest";
import { check, init } from "everystate";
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
