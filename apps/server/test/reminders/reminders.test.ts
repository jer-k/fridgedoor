import { check, init } from "everystate";
import { expect, it } from "vitest";
import {
  configs,
  recordedFingerprints,
  reminderFingerprint,
  reminderSpec,
} from "./reminders-spec.ts";

const mutations = [
  ["Exceptions", "read-type", "ReadType"],
  ["Exceptions", "read-event", "ReadEvent"],
  ["Exceptions", "act-type", "ActType"],
  ["Exceptions", "act-event", "ActEvent"],
  ["Exceptions", "allow-quiet", "QuietGate"],
  ["Exceptions", "allow-disabled", "DisabledGate"],
  ["Exceptions", "suppress-awake", "AwakeGate"],
  ["Exceptions", "allow-unscheduled", "TypeNeedsSchedule"],
  ["Actions", "skip-version", "SingleWinner"],
  ["Actions", "skip-revision", "CurrentReview"],
  ["Actions", "overwrite-settings", "SettingsRevision"],
  ["Actions", "pre-lock-clock", "ClockAtAdmission"],
  ["Receipts", "discard-receipt", "OriginalReceipt"],
  ["Receipts", "accept-amended", "OriginalReceipt"],
  ["Receipts", "notify-retry", "AtomicPublication"],
  ["Visibility", "clear-dismissal", "DismissalLifetime"],
  ["Visibility", "show-dismissed", "DismissalLifetime"],
  ["Visibility", "share-dismissal", "DisplayIsolation"],
  ["Visibility", "early-return", "SnoozeWindow"],
  ["Sources", "ignore-quiet", "VisibleItems"],
  ["Sources", "drop-chore", "VisibleItems"],
  ["Sources", "title-identity", "StableIdentity"],
  ["Sources", "ignore-incarnation", "StableIdentity"],
  ["Sources", "merge-kinds", "DistinctIdentity"],
  ["Inbox", "new-retry-id", "InboxRetry"],
  ["Inbox", "reuse-other-display", "InboxRetry"],
  ["Inbox", "allow-overlap", "InboxExclusion"],
  ["Inbox", "forget-on-pause", "InboxPause"],
] as const;

// SAFETY: configs is a closed object literal and Object.keys returns only its keys.
const names = Object.keys(configs) as Array<keyof typeof configs>;

it.each(names)(
  "%s exhausts the search",
  async (name) => {
    await init();
    const { result } = check(reminderSpec(name));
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
    const spec = reminderSpec(name);
    const config = spec.config.replace('Broken = "none"', `Broken = "${broken}"`);
    const { result } = check({ ...spec, config });
    const collisionAtInit = broken === "merge-kinds";
    expect(result.status, JSON.stringify(result)).toBe(
      collisionAtInit ? "invariant-init" : "invariant",
    );
    expect(result.name).toBe(property);
    expect(result.trace?.length).toBeGreaterThan(collisionAtInit ? 0 : 1);

    const remaining = config.split("\n").filter((line) => line !== `INVARIANT ${property}`);
    const { result: others } = check({ ...spec, config: remaining.join("\n") });
    expect(others.status, JSON.stringify(others)).toBe("ok");
    expect(others.queue).toBe(0);
  },
  120_000,
);

it("matches the reminders coverage fingerprint", () => {
  const expected = reminderFingerprint();
  expect(recordedFingerprints(), `Review verify-reminders before recording ${expected}.`).toEqual([
    expected,
  ]);
});
