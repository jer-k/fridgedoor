import { HtmlLocator, HtmlScene } from "@effect/ui/html/testing";
import { Locator } from "@effect/ui/testing";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { TaskViewEditorNoDeps } from "../../src/tasks/task-view-editor.ts";
import { viewEditorProps } from "./task-view-editor.cases.ts";

it.effect("shows selectable members when the member filter is enabled", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(TaskViewEditorNoDeps, viewEditorProps);
    const member = HtmlLocator.role("button", { name: "Ada" });
    const hint = Locator.text("This view will show only up-for-grabs tasks.", { exact: true });

    scene
      .expect(member)
      .toBeAbsent()
      .change(HtmlLocator.role("checkbox", { name: "Only selected members" }), { checked: true })
      .expect(member)
      .toExist()
      .expect(hint)
      .toExist()
      .click(member)
      .expect(hint)
      .toBeAbsent();
  }),
);
