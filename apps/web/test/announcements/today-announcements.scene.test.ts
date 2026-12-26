import { it } from "@effect/vitest";
import { Effect } from "effect";
import { Component, Mount } from "effect/ui";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Dialog, DialogEvents } from "effect/ui/kit";
import { Locator } from "effect/ui/testing";
import { KeepFocusThroughMove } from "../../src/components/keep-focus-through-move.ts";
import { ReturnToEditing } from "../../src/components/discard-question.ts";
import { TodayAnnouncementsNoDeps } from "../../src/announcements/today-announcements.ts";
import { pinnedNote, regularNote } from "./today-announcements.cases.ts";

const notes = [pinnedNote, regularNote];

const returnToEditing = ReturnToEditing({ asking: false });

/** Stands for one of the library dialog's own mounts, which a scene matches by name. */
const dialogMount = (name: string) =>
  Mount.make(name, { args: {} }, () => Effect.succeed(Component.noop));

const overlayKeyboard = dialogMount("TrackOverlayKeyboard");

const overlayScroll = dialogMount("TrackOverlayScroll");

const revealField = dialogMount("RevealDialogField");

const dialog = HtmlLocator.role("dialog", { name: "Announcements" });

const button = (name: string | RegExp) => HtmlLocator.role("button", { name });

it.effect("previews the pinned note and shows both notes in the announcements dialog", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(TodayAnnouncementsNoDeps, { dialogId: "announcements" });

    const pinned = Locator.text(pinnedNote.text, { exact: true });
    const regular = Locator.text(regularNote.text, { exact: true });

    scene.loaded("notes", notes);
    scene.expect(pinned).toExist();
    scene.expect(regular).toHaveCount(0);
    scene.expect(button("View all (2)")).toExist();

    scene
      .click(button("View all (2)"))
      .expectMount(overlayKeyboard())
      .expectMount(overlayScroll())
      .expectMount(revealField())
      .expectMount(KeepFocusThroughMove())
      .expectMount(returnToEditing);
    scene.expect(dialog).toExist();
    scene.expect(Locator.inside(dialog, pinned)).toExist();
    scene.expect(Locator.inside(dialog, regular)).toExist();

    scene.childEmit(
      Dialog,
      "announcements",
      DialogEvents.RequestedClose({ reason: "close-press" }),
    );
    scene.expect(dialog).toHaveCount(0);
  }),
);

it.effect(
  "previews a regular note when no notes are pinned and keeps Post available when empty",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(TodayAnnouncementsNoDeps, {});
      const regular = Locator.text(regularNote.text, { exact: true });

      scene.loaded("notes", [regularNote]).expect(regular).toExist();
      scene.loaded("notes", []).expect(regular).toHaveCount(0);
      scene.expect(button(/^View all/)).toHaveCount(0);
      scene.expect(button("Post announcement")).toBeDisabled(false);
    }),
);

it.effect("disables pinning and removing while the list refreshes", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(TodayAnnouncementsNoDeps, {});

    scene
      .loaded("notes", [pinnedNote])
      .click(button("View all (1)"))
      .expectMount(overlayKeyboard())
      .expectMount(overlayScroll())
      .expectMount(revealField())
      .expectMount(KeepFocusThroughMove())
      .expectMount(returnToEditing)
      .loaded("notes", [pinnedNote], { waiting: true });
    scene.expect(button(/^Unpin /)).toHaveAttribute("aria-disabled", "true");
    scene.expect(button(/^Remove /)).toHaveAttribute("aria-disabled", "true");
    scene.expect(button(/^Edit /)).toBeDisabled(false);

    scene.loaded("notes", [pinnedNote]);
    scene.expect(button(/^Unpin /)).toHaveAttribute("aria-disabled", false);
    scene.expect(button(/^Remove /)).toHaveAttribute("aria-disabled", false);
  }),
);

it.effect("keeps the edit draft when a refreshed note needs review", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(TodayAnnouncementsNoDeps, {});
    const draft = "Please put the returns in the tote by the door.";

    const updated = {
      ...pinnedNote,
      text: "Library books go back Sunday.",
      version: "3cb186e2-8f80-4c99-a9d7-b326febd1704",
    };

    const field = HtmlLocator.role("textbox", { name: "Announcement" });
    const edit = HtmlLocator.role("dialog", { name: "Edit announcement" });
    const save = button("Save changes");

    scene
      .loaded("notes", [pinnedNote])
      .click(button("View all (1)"))
      .expectMount(overlayKeyboard())
      .expectMount(overlayScroll())
      .expectMount(revealField())
      .expectMount(KeepFocusThroughMove())
      .expectMount(returnToEditing)
      .click(button(/^Edit /))
      .resolve(HtmlCommand.Focus, { found: true })
      .type(field, draft)
      .loaded("notes", [updated]);

    scene.expect(save).toHaveAttribute("aria-disabled", "true");
    scene.expect(Locator.inside(edit, Locator.text(updated.text, { exact: true }))).toExist();
    scene.click(button("Keep my draft")).resolve(HtmlCommand.Focus, { found: true });
    scene.expect(save).toHaveAttribute("aria-disabled", false);
    scene.expect(field).toHaveValue(draft);
  }),
);

it.effect("keeps a conflict visible through an unrelated refresh and a failed read", () =>
  Effect.gen(function* () {
    const changedNote = {
      ...pinnedNote,
      text: "Library books go back Monday.",
      version: "05a247c3-0936-45f9-917e-bc8cdd32e19c",
    };

    const scene = yield* HtmlScene.make(TodayAnnouncementsNoDeps, {});
    const review = HtmlLocator.role("button", { name: "Use current text" });
    const save = HtmlLocator.role("button", { name: "Save changes" });
    const alert = HtmlLocator.role("alert");
    const currentText = Locator.inside(HtmlLocator.role("dialog"), Locator.text(changedNote.text));

    scene
      .loaded("notes", [pinnedNote])
      .click(button("View all (1)"))
      .expectMount(overlayKeyboard())
      .expectMount(overlayScroll())
      .expectMount(revealField())
      .expectMount(KeepFocusThroughMove())
      .expectMount(returnToEditing)
      .click(button(/^Edit /))
      .resolve(HtmlCommand.Focus, { found: true })
      .loaded("notes", [changedNote]);
    scene.expect(review).toHaveAttribute("aria-disabled", false);

    scene.loaded("notes", [changedNote], { waiting: true });
    scene.expect(alert).toHaveText(/changed elsewhere/);
    scene.expect(currentText).toExist();
    scene.expect(review).toHaveAttribute("aria-disabled", "true");
    scene.expect(save).toHaveAttribute("aria-disabled", "true");

    scene.loadFailed("notes", "unavailable");
    scene.expect(alert).toHaveText(/changed elsewhere/);
    scene.expect(currentText).toExist();
    scene.expect(Locator.text("Announcements may be out of date.")).toBeAbsent();
    scene.expect(review).toHaveAttribute("aria-disabled", "true");
    scene.expect(save).toHaveAttribute("aria-disabled", "true");

    scene.loaded("notes", [changedNote]);
    scene.click(review).resolve(HtmlCommand.Focus, { found: true });
    scene
      .expect(HtmlLocator.role("textbox", { name: "Announcement" }))
      .toHaveValue(changedNote.text);
    scene.expect(save).toHaveAttribute("aria-disabled", false);
  }),
);
