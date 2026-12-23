import { expect, it } from "vitest";
import { departureFingerprint, recordedFingerprints } from "./departure-spec.ts";

it("matches the departure-checklists coverage fingerprint", () => {
  const expected = departureFingerprint();
  expect(
    recordedFingerprints(),
    `Review verify-departure-checklists before recording ${expected}.`,
  ).toEqual([expected]);
});
