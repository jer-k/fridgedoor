import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Checkbox, CheckboxEvents, CheckboxGroup, CheckboxGroupEvents } from "effect/ui/kit";
import { Locator } from "effect/ui/testing";
import { it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";
import { ReturnToEditing } from "../../src/components/discard-question.ts";
import { TaskViewEditorNoDeps } from "../../src/tasks/task-view-editor.ts";
import { viewEditorProps } from "./task-view-editor.cases.ts";

/** Stands for one of the library's own mounts, which a scene matches by name. */
const libraryMount = (name: string) =>
  Mount.make(name, { args: {} }, () => Effect.succeed(Component.noop));

const RevealNotice = Mount.make(
  "RevealEditorNotice",
  { args: { message: Schema.NullOr(Schema.String) } },
  () => Effect.succeed(Component.noop),
);

/** One of the view's four list boxes, by the element that holds its mount. */
const select = (index: number) =>
  Locator.make(`select ${index}`, (root) =>
    Locator.className("fd-popup-root")
      .all(root)
      .slice(index, index + 1),
  );

it.effect("shows selectable members when the member filter is enabled", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(TaskViewEditorNoDeps, viewEditorProps);
    const member = HtmlLocator.role("checkbox", { name: "Ada" });

    const hint = Locator.text(
      "For up-for-grabs tasks only, select no one and include unassigned tasks.",
      { exact: true },
    );

    for (let index = 0; index < 4; index++) {
      scene.expectMount(select(index), libraryMount("TrackSelectInput")());
    }

    scene
      .expectMount(ReturnToEditing({ asking: false }))
      .expectMount(libraryMount("TrackOverlayKeyboard")())
      .expectMount(libraryMount("RevealDialogField")())
      .expectMount(libraryMount("TrackOverlayScroll")())
      .expectMount(RevealNotice({ message: null }))
      .expect(member)
      .toBeAbsent()
      .childEmit(Checkbox, "Only selected members", CheckboxEvents.Toggled({ checked: true }))
      .expect(member)
      .toExist()
      .expect(hint)
      .toExist()
      .childEmit(CheckboxGroup, "chips", CheckboxGroupEvents.Updated({ value: ["ada"] }))
      .expect(hint)
      .toExist();
  }),
);
