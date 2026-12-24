import { check, init } from "everystate";
import { expect, it } from "vitest";
import { configs, adminSpec } from "./admin-spec.ts";

const mutations = [
  ["Gate", "open-google", "GoogleProtectedOnly"],
  ["Gate", "skip-credentials", "ProtectedCredentials"],
  ["Gate", "bad-config", "MisconfiguredDenies"],
  ["Gate", "close-disabled", "OpenModes"],
  ["Gate", "skip-intent", "DeliberateWrites"],
  ["Gate", "challenge-all", "AdminReadChallenge"],
  ["Gate", "cache-denial", "PrivateDenials"],
  ["Name", "ignore-version", "ConcurrentSaves"],
  ["Name", "old-receipt", "ExactRetry"],
  ["Name", "auto-review", "ReviewedVersion"],
  ["Name", "drop-draft", "DraftRetention"],
  ["Name", "auto-read", "ExplicitReads"],
] as const;

it.each(configs)("%s exhausts the search", async (name) => {
  await init();
  const { result } = check(adminSpec(name));
  expect(result.status, JSON.stringify(result)).toBe("ok");
  expect(result.distinct).toBeGreaterThan(0);
  expect(result.queue).toBe(0);
});

it.each(mutations)("%s with %s violates only %s", async (name, broken, property) => {
  await init();
  const spec = adminSpec(name);
  const config = spec.config.replace('Broken = "none"', `Broken = "${broken}"`);
  const { result } = check({ ...spec, config });
  expect(result.status, JSON.stringify(result)).toBe("invariant");
  expect(result.name).toBe(property);
  expect(result.trace?.length).toBeGreaterThan(1);

  const remaining = config.split("\n").filter((line) => line !== `INVARIANT ${property}`);
  const { result: others } = check({ ...spec, config: remaining.join("\n") });
  expect(others.status, JSON.stringify(others)).toBe("ok");
  expect(others.queue).toBe(0);
});
