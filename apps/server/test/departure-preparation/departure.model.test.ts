import { check, init } from "everystate";
import { expect, it } from "vitest";
import { configs, departureSpec } from "./departure-spec.ts";

const mutations = [
  ["Links", "duplicate", "UniqueSlot"],
  ["Links", "ignore-revision", "ReviewedRevisions"],
  ["Links", "accept-changed", "ExactLinkReceipt"],
  ["Links", "use-old-clock", "BeforeLeaveBy"],
  ["Lifecycle", "follow-edit", "Invalidated"],
  ["Lifecycle", "drop-preserved", "Preserved"],
  ["Lifecycle", "delete-chore", "ChoreSurvives"],
  ["Lifecycle", "ignore-review", "ReviewedReplacement"],
  ["Completion", "separate-status", "CanonicalStatus"],
  ["Completion", "keep-version", "SlotVersion"],
  ["Completion", "ignore-slot-version", "CurrentObservation"],
  ["Completion", "replay-changed", "ExactCompletionReceipt"],
  ["Completion", "publish-noop", "OncePublished"],
  ["Locks", "checklist-first", "NoLockCycle"],
  ["Locks", "early-clock", "ClockAfterLocks"],
  ["Web", "new-attempt", "SameAttempt"],
  ["Web", "skip-review", "FreshReview"],
  ["Web", "match-by-id", "MatchingRow"],
] as const;

it.each(configs)(
  "%s exhausts the search",
  async (name) => {
    await init();
    const { result } = check(departureSpec(name));
    expect(result.status, JSON.stringify(result)).toBe("ok");
    expect(result.distinct).toBeGreaterThan(0);
    expect(result.queue).toBe(0);
  },
  120_000,
);

it.each(mutations)(
  "%s with %s violates only %s",
  async (name, broken, property) => {
    await init();
    const spec = departureSpec(name);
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
  120_000,
);
