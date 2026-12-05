import { assert, describe, it } from "@effect/vitest";
import { demoDataForStage } from "../../src/cloudflare/demo-stage.ts";

const forbidden = { error: "FRIDGEDOOR_DEMO_DATA=true is forbidden on the prod stage." };

const on = { enabled: true };

const off = { enabled: false };

describe.each([
  ["preview", "do-sqlite", on, on, off],
  ["preview", "hyperdrive", off, on, off],
  ["prod", "do-sqlite", off, forbidden, off],
  ["prod", "hyperdrive", off, forbidden, off],
  ["e2e", "do-sqlite", off, off, off],
  ["e2e", "hyperdrive", off, off, off],
] as const)("%s with %s", (stage, store, defaultValue, enabled, disabled) => {
  it("resolves the default and both explicit settings", () => {
    assert.deepEqual(demoDataForStage(stage, store, undefined), defaultValue);
    assert.deepEqual(demoDataForStage(stage, store, "true"), enabled);
    assert.deepEqual(demoDataForStage(stage, store, "false"), disabled);
  });
});
