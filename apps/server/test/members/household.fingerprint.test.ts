import { expect, it } from "vitest";
import { householdFingerprint, recordedFingerprints } from "./household-spec.ts";

it("matches the members-time-zone coverage fingerprint", () => {
  const expected = householdFingerprint();
  expect(
    recordedFingerprints(),
    `Review verify-members-time-zone before recording ${expected}.`,
  ).toEqual([expected]);
});
