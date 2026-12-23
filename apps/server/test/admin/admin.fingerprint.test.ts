import { expect, it } from "vitest";
import { adminFingerprint, recordedFingerprints } from "./admin-spec.ts";

it("matches the administration coverage fingerprint", () => {
  const expected = adminFingerprint();
  expect(
    recordedFingerprints(),
    `Review verify-admin-access before recording ${expected}.`,
  ).toEqual([expected]);
});
