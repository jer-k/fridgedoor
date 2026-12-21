import { describe, expect, it } from "@effect/vitest";
import { check, init } from "everystate";
import {
  completionSpec,
  configs,
  coverageFingerprint,
  coveredFiles,
  recordedFingerprints,
} from "./task-completions-spec.ts";

const breaks = [
  ["Guarded", "type", "TypeOK"],
  ["Mixed", "retry", "ExactlyOnce"],
  ["Guarded", "task-version", "NoStaleWrite"],
  ["Guarded", "actor-version", "NoStaleWrite"],
  ["Mixed", "slot-version", "NoStaleWrite"],
  ["Mixed", "receipt", "RetriesExpire"],
  ["Mixed", "reject-retry", "LatestRetryReturnsSuccess"],
  ["Mixed", "rejection", "RejectionsAreAtomic"],
  ["Mixed", "signature", "RetryBindsPayload"],
  ["Cycles", "partial", "AdvancesAfterAllSlots"],
  ["Cycles", "schedule", "NextDueDate"],
  ["Cycles", "floor", "NextDueDate"],
  ["Cycles", "old-cycle", "RejectsOldCycleCompletion"],
  ["Cycles", "undo-cycle", "RejectsUndoWithLaterActivity"],
] as const;

const properties = new Set(breaks.map(([, , property]) => `INVARIANT ${property}`));

describe("the task completions model", () => {
  it.each(configs)(
    "checks every property in %s",
    async (environment) => {
      await init();
      const spec = completionSpec(environment);
      expect(
        new Set(spec.config.split("\n").filter((line) => line.startsWith("INVARIANT "))),
      ).toEqual(properties);

      const { result } = check(spec);
      expect(result.status, JSON.stringify(result, null, 2)).toBe("ok");
      expect(result.distinct).toBeGreaterThan(0);
      expect(result.queue).toBe(0);
    },
    30_000,
  );

  it.each(breaks)("%s with %s breaks %s", async (environment, broken, property) => {
    await init();
    const spec = completionSpec(environment);
    const invariant = `INVARIANT ${property}`;

    const config = spec.config
      .replace('Broken = "none"', `Broken = "${broken}"`)
      .split("\n")
      .filter((line) => !line.startsWith("INVARIANT ") || line === invariant)
      .join("\n");

    const { result } = check({ ...spec, config });
    expect(result.status, JSON.stringify(result, null, 2)).toBe("invariant");
    expect(result.name).toBe(property);
    expect(result.trace?.length).toBeGreaterThan(1);
  });
});

describe("the task completion coverage record", () => {
  it("matches the covered code", () => {
    const current = coverageFingerprint();
    const recorded = recordedFingerprints();

    expect(recorded, "SKILL.md must record exactly one **Covered fingerprint:** line").toHaveLength(
      1,
    );

    expect(
      recorded[0],
      `${coveredFiles.join(", ")} changed since the model was last confirmed against them. ` +
        "Follow .agents/skills/verify-task-completions/SKILL.md to re-confirm the coverage record, " +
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
