import { HtmlLocator, HtmlPlay } from "@effect/ui/html/testing";
import { TestHost } from "@effect/ui/testing";
import { it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { TaskViewEditorNoDeps } from "../../src/tasks/task-view-editor.ts";
import { viewEditorLayer, viewEditorProps } from "./task-view-editor.cases.ts";

it.effect("keeps a failed view draft open for retry", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(TaskViewEditorNoDeps, viewEditorProps);
    const name = HtmlLocator.role("textbox", { name: "View name" });
    const save = HtmlLocator.role("button", { name: "Save view" });

    yield* play.type(name, "Morning routines");
    yield* play.submit(save);
    yield* play.expect(HtmlLocator.role("alert")).toHaveText("Couldn’t save this view.");
    yield* play.expect(name).toHaveValue("Morning routines");
  }).pipe(Effect.provide(Layer.merge(viewEditorLayer, TestHost.layer()))),
);
