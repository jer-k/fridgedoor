import { assert, describe, it } from "@effect/vitest";
import { storybookStage } from "../src/storybook-stage.ts";

describe("storybookStage", () => {
  it("enables the stable workers.dev URL and Preview URLs on main", () => {
    assert.deepEqual(storybookStage("main"), {
      name: "fridgedoor-storybook",
      workersDev: { enabled: true, previewsEnabled: true },
    });
  });

  it.each(["pr-42", "workbench", "a", "a".repeat(42)])(
    "uses a named Preview of the Storybook Worker for %s",
    (name) => {
      assert.deepEqual(storybookStage(name), {
        preview: { of: "fridgedoor-storybook", name },
      });
    },
  );

  it.each(["", "1-pr", "-pr", "pr-", "PR-42", "pr_42", "a".repeat(43)])(
    "rejects the invalid Preview name %j",
    (name) => assert.isUndefined(storybookStage(name)),
  );
});
