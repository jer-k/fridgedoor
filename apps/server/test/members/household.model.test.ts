import { check, init } from "everystate";
import { expect, it } from "vitest";
import { configs, householdSpec } from "./household-spec.ts";

const mutations = [
  ["Members", "stale-edit", "ReviewedVersion"],
  ["Members", "partial-create", "AtomicAccounts"],
  ["Members", "bypass-block", "RefusedRemoval"],
  ["Members", "publish-rejected", "CommittedPublication"],
  ["Members", "new-id", "MemberRecovery"],
  ["TimeZone", "stale-zone", "ZoneVersion"],
  ["TimeZone", "accept-older", "ExactRetry"],
  ["TimeZone", "unguarded-board", "DependentZone"],
  ["TimeZone", "use-device", "KnownZone"],
  ["TimeZone", "skip-review", "ReviewedChoice"],
] as const;

it.each(configs)(
  "%s exhausts the search",
  async (name) => {
    await init();
    const { result } = check(householdSpec(name));
    expect(result.status, JSON.stringify(result)).toBe("ok");
    expect(result.distinct).toBeGreaterThan(0);
    expect(result.queue).toBe(0);
  },
  5_000,
);

it.each(mutations)(
  "%s with %s violates only %s",
  async (name, broken, property) => {
    await init();
    const spec = householdSpec(name);
    const config = spec.config.replace('Broken = "none"', `Broken = "${broken}"`);
    const { result } = check({ ...spec, config });
    expect(result.status, JSON.stringify(result)).toBe("invariant");
    expect(result.name).toBe(property);
    expect(result.trace?.length).toBeGreaterThan(1);

    const remaining = config.split("\n").filter((line) => line !== `INVARIANT ${property}`);
    const { result: others } = check({ ...spec, config: remaining.join("\n") });
    expect(others.status, JSON.stringify(others)).toBe("ok");
    expect(others.queue).toBe(0);
  },
  5_000,
);
