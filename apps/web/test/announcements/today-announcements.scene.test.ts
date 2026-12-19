import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Dialog, DialogEvents } from "effect/ui/kit";
import { Locator } from "effect/ui/testing";
import { TodayAnnouncementsNoDeps } from "../../src/announcements/today-announcements.ts";
import { pinnedNote, regularNote } from "./today-announcements.cases.ts";

const notes = [pinnedNote, regularNote];

const dialog = HtmlLocator.role("dialog", { name: "Announcements" });

const button = (name: string | RegExp) => HtmlLocator.role("button", { name });

it.effect("previews the pinned note and shows both notes in the announcements dialog", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(TodayAnnouncementsNoDeps, {});
    const pinned = Locator.text(pinnedNote.text, { exact: true });
    const regular = Locator.text(regularNote.text, { exact: true });

    scene.loaded("notes", notes);
    scene.expect(pinned).toExist();
    scene.expect(regular).toHaveCount(0);
    scene.expect(button("View all (2)")).toExist();

    scene.childEmit(Dialog, DialogEvents.RequestedOpen({ triggerId: null }));
    scene.expect(dialog).toExist();
    scene.expect(Locator.inside(dialog, pinned)).toExist();
    scene.expect(Locator.inside(dialog, regular)).toExist();

    scene.childEmit(Dialog, DialogEvents.RequestedClose({ reason: "close-press" }));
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
      .childEmit(Dialog, DialogEvents.RequestedOpen({ triggerId: null }))
      .click(button("Edit"))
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
