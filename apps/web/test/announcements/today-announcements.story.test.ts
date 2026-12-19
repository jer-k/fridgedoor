import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlCommand } from "effect/ui/html";
import { Story } from "effect/ui/testing";
import {
  TodayAnnouncementsMessage as Message,
  TodayAnnouncementsNoDeps,
} from "../../src/announcements/today-announcements.ts";

const original = {
  id: "picnic",
  text: "Meet at noon.",
  pinned: false,
  version: "1d7924b9-5527-43ea-a725-9ade3daf5b3c",
};

const updated = {
  ...original,
  text: "Meet at one.",
  version: "05a247c3-0936-45f9-917e-bc8cdd32e19c",
};

it.effect("rejects a review click when the displayed revision has changed or been removed", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(TodayAnnouncementsNoDeps, {});
    const text = "Meet at two.";
    const reviewed = Message.ClickedReview({ note: updated, keepDraft: true });

    const newer = {
      ...updated,
      text: "Meet at three.",
      version: "f310cb11-6034-4b52-8a47-08ce28a4135f",
    };

    story
      .loaded("notes", [original])
      .send(Message.ClickedEdit({ note: original }))
      .resolve(HtmlCommand.Focus, { found: true })
      .send(Message.ChangedText({ text }))
      .loaded("notes", [newer]);
    const { panel } = story.model;

    story.send(reviewed);
    expect(story.model).toMatchObject({ panel, text });

    story.loaded("notes", []);
    story.send(reviewed);
    expect(story.model).toMatchObject({ panel, text });

    story
      .send(Message.ClickedReview({ note: null, keepDraft: true }))
      .resolve(HtmlCommand.Focus, { found: true });
    expect(story.model.panel?._tag).toBe("New");
    expect(story.model.text).toBe(text);
  }),
);
