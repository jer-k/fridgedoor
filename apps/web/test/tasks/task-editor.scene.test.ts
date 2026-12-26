import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";
import { ReturnToEditing } from "../../src/components/discard-question.ts";
import { StartInTitle, TaskEditorNoDeps } from "../../src/tasks/task-editor.ts";
import { customTask, taskEditorProps } from "./task-editor.cases.ts";

/** Stands for one of the library's own mounts, which a scene matches by name. */
const libraryMount = (name: string) =>
  Mount.make(name, { args: {} }, () => Effect.succeed(Component.noop));

const RevealNotice = Mount.make(
  "RevealEditorNotice",
  { args: { message: Schema.NullOr(Schema.String) } },
  () => Effect.succeed(Component.noop),
);

/** A list or picker box, by its place among them, to reach the mount on it. */
const popup = (index: number) =>
  Locator.make(`popup ${index}`, (root) =>
    Locator.className("fd-popup-root")
      .all(root)
      .slice(index, index + 1),
  );

it.effect("offers a replacement path for custom schedules", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(TaskEditorNoDeps, { ...taskEditorProps, task: customTask });
    scene
      .expectMount(ReturnToEditing({ asking: false }))
      .expectMount(StartInTitle())
      .expectMount(libraryMount("TrackOverlayScroll")())
      .expectMount(libraryMount("TrackOverlayKeyboard")())
      .expectMount(RevealNotice({ message: null }))
      .expectMount(libraryMount("TrackSelectInput")())
      .expect(HtmlLocator.role("combobox", { name: "Repeat" }))
      .toBeAbsent()
      .click(HtmlLocator.role("button", { name: "Replace schedule" }))
      .expectMount(popup(1), libraryMount("TrackSelectInput")())
      .expectMount(libraryMount("TrackPickerRoot")())
      .expectMount(popup(3), libraryMount("TrackSelectInput")())
      .expect(HtmlLocator.role("combobox", { name: "Repeat" }))
      .toHaveText("Once");
  }),
);
