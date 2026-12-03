import { HtmlLocator, HtmlScene } from "@effect/ui/html/testing";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { TaskEditorNoDeps } from "../../src/tasks/task-editor.ts";
import { customTask, taskEditorProps } from "./task-editor.cases.ts";

it.effect("offers a replacement path for custom schedules", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(TaskEditorNoDeps, { ...taskEditorProps, task: customTask });
    scene
      .expect(HtmlLocator.role("combobox", { name: "Repeat" }))
      .toBeAbsent()
      .click(HtmlLocator.role("button", { name: "Replace schedule" }))
      .expect(HtmlLocator.role("combobox", { name: "Repeat" }))
      .toHaveValue("once");
  }),
);
