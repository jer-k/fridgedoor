import { assert, describe, it } from "@effect/vitest";
import { demoDataForStage, previewCalendarForStage } from "../../src/cloudflare/demo-stage.ts";

describe.each([
  ["main", "do-sqlite", true, true],
  ["main", "hyperdrive", false, true],
  ["pr-42", "do-sqlite", true, true],
  ["pr-42", "hyperdrive", false, true],
  ["dev_user", "do-sqlite", true, true],
  ["dev_user", "hyperdrive", false, true],
  ["e2e", "do-sqlite", false, false],
  ["e2e", "hyperdrive", false, false],
] as const)("%s with %s", (stage, store, defaultValue, enabled) => {
  it("resolves the default and both explicit settings", () => {
    assert.equal(demoDataForStage(stage, store, undefined), defaultValue);
    assert.equal(demoDataForStage(stage, store, "true"), enabled);
    assert.equal(demoDataForStage(stage, store, "false"), false);
  });
});

it("backfills only the deployed main demo and seeds fresh PR demos", () => {
  assert.equal(previewCalendarForStage("main", false, true), "backfill");
  assert.equal(previewCalendarForStage("pr-42", false, true), "true");

  for (const stage of ["main", "pr-42"]) {
    assert.equal(previewCalendarForStage(stage, true, true), "false");
    assert.equal(previewCalendarForStage(stage, false, false), "false");
  }

  for (const stage of ["e2e", "dev", "pr-42-extra", "pr-0"]) {
    assert.equal(previewCalendarForStage(stage, false, true), "false");
  }
});
