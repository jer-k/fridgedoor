import { check, init } from "everystate";
import { expect, it } from "vitest";
import { configs, pairingFingerprint, pairingSpec, recordedFingerprints } from "./pairing-spec.ts";

const mutations = [
  ["Link", "ignore-code", "IssuedOnce"],
  ["Link", "wrong-proof", "ProofIsolation"],
  ["Link", "read-wrong-proof", "ProofIsolation"],
  ["Link", "leak-challenge", "PrivateChallenge"],
  ["Link", "overwrite-link", "ActiveLink"],
  ["Link", "stale-review", "CurrentReview"],
  ["Link", "partial-edit", "AtomicPreferences"],
  ["Link", "erase-prefs", "PreservedPreferences"],
  ["Link", "publish-rejection", "Publication"],
  ["Expiry", "pre-lock-clock", "LiveAtAdmission"],
  ["Attempts", "extra-attempt", "AttemptBudget"],
  ["Attempts", "rollback-miss", "FailedGuessCounts"],
  ["Capacity", "stale-capacity", "PendingCapacity"],
  ["Browser", "ignore-lease", "StartOwnership"],
  ["Browser", "stale-start", "StartOwnership"],
  ["Browser", "strand-lease", "LeaseRelease"],
  ["Browser", "stale-reply", "FreshReply"],
  ["Browser", "drop-uncertain", "UncertainProof"],
  ["Browser", "show-stale-code", "CheckedCode"],
  ["StatusTimer", "fixed-timer", "StatusResynchronizesExpiry"],
  ["StatusTimer", "uncorrected-status", "StatusResynchronizesExpiry"],
  ["View", "expiry-only", "CurrentCodeOnRead"],
  ["Presence", "touch-display", "PresenceIdentity"],
] as const;

// SAFETY: configs is a closed literal and Object.keys returns only its keys.
const names = Object.keys(configs) as Array<keyof typeof configs>;

it.each(names)(
  "%s exhausts the search",
  async (name) => {
    await init();
    const { result } = check(pairingSpec(name));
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
    const spec = pairingSpec(name);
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

it("matches the pairing coverage fingerprint", () => {
  const expected = pairingFingerprint();

  expect(
    recordedFingerprints(),
    `Review verify-display-pairing before recording ${expected}.`,
  ).toEqual([expected]);
});
