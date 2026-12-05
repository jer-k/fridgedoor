import { assert, it } from "@effect/vitest";
import { demoDataForStage } from "../../src/cloudflare/demo-stage.ts";

it("defaults local and preview stages to demo data and allows disabling it", () => {
  assert.deepEqual(demoDataForStage("preview", undefined), { enabled: true });
  assert.deepEqual(demoDataForStage("dev", "false"), { enabled: false });
});

it("rejects demo data in production and keeps the e2e stage empty", () => {
  assert.match(demoDataForStage("prod", "true").error ?? "", /forbidden on the prod stage/);
  assert.deepEqual(demoDataForStage("prod", undefined), { enabled: false });
  assert.deepEqual(demoDataForStage("e2e", undefined), { enabled: false });
  assert.deepEqual(demoDataForStage("e2e", "true"), { enabled: false });
});
