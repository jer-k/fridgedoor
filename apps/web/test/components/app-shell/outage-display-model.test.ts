import { expect, it } from "@effect/vitest";
import { check, init } from "everystate";
import {
  outageDisplaySpec,
  outageFingerprint,
  recordedFingerprint,
} from "./outage-display-spec.ts";

it.each(["Display", "Probe"] as const)(
  "exhausts %s",
  async (config) => {
    await init();

    const { result } = check(outageDisplaySpec(config));

    expect(result.status, JSON.stringify(result)).toBe("ok");
    expect(result.queue).toBe(0);
  },
  120_000,
);

it.each([
  ["Display", "foreign", "RequestedContent"],
  ["Display", "permanent", "PermanentHidden"],
  ["Display", "hidden", "NoticeMatches"],
  ["Display", "newest", "Oldest"],
  ["Display", "stuck", "Recovered"],
  ["Probe", "immediate", "BriefQuiet"],
] as const)(
  "%s detects %s",
  async (variant, broken, property) => {
    await init();
    const spec = outageDisplaySpec(variant);

    const config = spec.config
      .replace('Broken = "none"', `Broken = "${broken}"`)
      .split("\n")
      .filter((line) => !line.startsWith("INVARIANT ") || line === `INVARIANT ${property}`)
      .join("\n");

    const { result } = check({ ...spec, config });

    expect(result.status, JSON.stringify(result)).toBe("invariant");
    expect(result.name).toBe(property);
    expect(result.trace?.length).toBeGreaterThan(0);
  },
  120_000,
);

it("matches the covered code", () => {
  const fingerprint = outageFingerprint();
  expect(recordedFingerprint(), fingerprint).toEqual([fingerprint]);
});
