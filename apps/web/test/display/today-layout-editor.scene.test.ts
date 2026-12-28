import { it } from "@effect/vitest";
import { Effect } from "effect";
import { Component, Mount } from "effect/ui";
import { AsyncResult } from "effect/reactivity";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Checkbox, CheckboxEvents, Dialog, DialogEvents } from "effect/ui/kit";
import { ReturnToEditing } from "../../src/components/discard-question.ts";
import { SaveTodayLayout, TodayLayoutEditorNoDeps } from "../../src/display/today-layout-editor.ts";
import { defaultLayout } from "./today-layout-editor.cases.ts";

/** A scene matches the library's overlay mounts by name. */
const dialogMount = (name: string) =>
  Mount.make(name, { args: {} }, () => Effect.succeed(Component.noop))({});

const returnToEditing = ReturnToEditing({ asking: false });

const openEditor = (scene: HtmlScene.Steps<typeof TodayLayoutEditorNoDeps>) =>
  scene
    .childEmit(Dialog, DialogEvents.RequestedOpen({ triggerId: null }))
    .expectMount(returnToEditing)
    .expectMount(dialogMount("TrackOverlayKeyboard"))
    .expectMount(dialogMount("RevealDialogField"))
    .expectMount(dialogMount("InitialDialogFocus"))
    .expectMount(dialogMount("TrackOverlayScroll"));

const button = (name: string) => HtmlLocator.role("button", { name });

it.effect("offers rewards progress as a hidden widget that can be opted into", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(TodayLayoutEditorNoDeps, {
      layout: AsyncResult.success(defaultLayout),
    });

    const showRewards = HtmlLocator.role("checkbox", { name: "Show Rewards progress" });
    openEditor(scene);
    scene.expect(showRewards).toBeChecked(false);
    scene.childEmit(Checkbox, "rewards-progress", CheckboxEvents.Toggled({ checked: true }));
    scene.expect(showRewards).toBeChecked();
    scene.expect(button("Save layout")).toHaveAttribute("aria-disabled", false);
  }),
);

it.effect("keeps a draft on live updates and requires an explicit choice before rebasing", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(TodayLayoutEditorNoDeps, {
      layout: AsyncResult.success(defaultLayout),
    });

    const showAgenda = HtmlLocator.role("checkbox", { name: "Show Agenda" });
    const save = button("Save layout");
    const latest = { ...defaultLayout, version: 1, customized: true };

    openEditor(scene).childEmit(Checkbox, "agenda", CheckboxEvents.Toggled({ checked: false }));
    scene.props({ layout: AsyncResult.success(latest) });
    scene.expect(showAgenda).toBeChecked(false);
    scene.expect(save).toHaveAttribute("aria-disabled", "true");

    scene.click(button("Keep my edits")).click(save).fail(SaveTodayLayout, "conflict");
    scene.expect(showAgenda).toBeChecked(false);
    scene.expect(save).toHaveAttribute("aria-disabled", "true");

    scene.props({ layout: AsyncResult.success({ ...latest, version: 2 }) });
    scene.click(button("Keep my edits")).click(save);
    scene.resolve(SaveTodayLayout, { ...latest, version: 3 });
    scene.expect(HtmlLocator.role("dialog")).toHaveText(/Layout saved for this display/u);
  }),
);

it.effect("stages defaults and lets the user discard the reset", () =>
  Effect.gen(function* () {
    const custom = {
      ...defaultLayout,
      version: 4,
      customized: true,
      widgets: defaultLayout.widgets.map((widget) =>
        widget.id === "agenda" ? { ...widget, visible: false } : widget,
      ),
    };

    const scene = yield* HtmlScene.make(TodayLayoutEditorNoDeps, {
      layout: AsyncResult.success(custom),
    });

    const showAgenda = HtmlLocator.role("checkbox", { name: "Show Agenda" });

    openEditor(scene).click(button("Restore defaults"));
    scene.expect(HtmlLocator.role("dialog")).toHaveText(/Default layout ready to save/u);
    scene.click(button("Cancel"));
    openEditor(scene);
    scene.expect(showAgenda).toBeChecked(false);
    scene.expect(button("Save layout")).toHaveAttribute("aria-disabled", "true");
  }),
);
