import { HtmlLocator, HtmlPlay } from "@effect/ui/html/testing";
import { TestHost } from "@effect/ui/testing";
import { it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { TaskEditorNoDeps } from "../../src/tasks/task-editor.ts";
import { taskEditorLayer, taskEditorProps } from "./task-editor.cases.ts";

it.effect("keeps the drawer and draft open after validation and write failures", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(TaskEditorNoDeps, taskEditorProps);
    const save = HtmlLocator.role("button", { name: "Save task" });
    const title = HtmlLocator.role("textbox", { name: "Title" });

    yield* play.submit(save);
    yield* play.expect(HtmlLocator.role("alert")).toHaveText("Enter a title.");
    yield* play.type(title, "Sort recycling");
    yield* play.submit(save);
    yield* play.expect(HtmlLocator.role("alert")).toHaveText("Couldn’t save this task.");
    yield* play.expect(title).toHaveValue("Sort recycling");
  }).pipe(Effect.provide(Layer.merge(taskEditorLayer, TestHost.layer()))),
);
