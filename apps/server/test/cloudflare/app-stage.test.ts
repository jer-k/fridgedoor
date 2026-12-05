import { assert, describe, it } from "@effect/vitest";
import { appStage } from "../../src/cloudflare/app-stage.ts";

describe("appStage", () => {
  it("enables only the stable workers.dev URL on main", () => {
    assert.deepEqual(appStage("main", false), {
      name: "fridgedoor",
      workersDev: { enabled: true, previewsEnabled: false },
    });
  });

  it.each(["pr-42", "workbench", "workbench-42", "a", "a".repeat(52)])(
    "uses a named Preview of the parent for %s",
    (name) => {
      assert.deepEqual(appStage(name, false), {
        preview: { of: "fridgedoor", name },
      });
    },
  );

  it.each(["", "1-pr", "-pr", "pr-", "PR-42", "pr_42", "a".repeat(53)])(
    "rejects the invalid Preview name %j",
    (name) => assert.isUndefined(appStage(name, false)),
  );

  it.each([
    ["dev_user", "fridgedoor-dev-user"],
    ["e2e", "fridgedoor-e2e"],
    ["main", "fridgedoor-main"],
  ])("uses a local Worker for %s in dev mode", (stage, name) => {
    assert.deepEqual(appStage(stage, true), {
      name,
      workersDev: { enabled: true, previewsEnabled: false },
    });
  });
});
