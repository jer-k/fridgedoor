import { assert, describe, it } from "@effect/vitest";
import { demoDataForStage } from "../../src/cloudflare/demo-stage.ts";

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
