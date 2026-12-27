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

const typed = "Bins go out tonight.";

it.effect("asks about a typed note on a new post and on an edit, until it is discarded", () =>
  Effect.gen(function* () {
    for (const opened of [Message.ClickedPost(), Message.ClickedEdit({ note: original })]) {
      const story = yield* Story.make(TodayAnnouncementsNoDeps, {});

      story
        .loaded("notes", [original])
        .send(Message.OpenedDialog({ post: false, method: "mouse" }))
        .send(opened)
        .resolve(HtmlCommand.Focus, { found: true })
        .send(Message.ChangedText({ text: typed }))
        .send(Message.RequestedClose());
      expect(story.model).toMatchObject({ asking: true, text: typed });
      story.send(Message.ClickedKeepEditing());
      expect(story.model).toMatchObject({ asking: false, text: typed });
      expect(story.model.panel).not.toBeNull();

      story.send(Message.RequestedClose()).send(Message.ClickedDiscard());
      expect(story.model).toMatchObject({ asking: false, panel: null });
    }
  }),
);

it.effect("closes a draft changed back to its opening text", () =>
  Effect.gen(function* () {
    for (const [open, text] of [
      [Message.ClickedPost(), ""],
      [Message.ClickedEdit({ note: original }), original.text],
    ] as const) {
      const story = yield* Story.make(TodayAnnouncementsNoDeps, {});

      story
        .loaded("notes", [original])
        .send(Message.OpenedDialog({ post: false, method: "mouse" }))
        .send(open)
        .resolve(HtmlCommand.Focus, { found: true })
        .send(Message.ChangedText({ text: typed }))
        .send(Message.ChangedText({ text }))
        .send(Message.RequestedClose());
      expect(story.model).toMatchObject({ asking: false, panel: null });
    }
  }),
);
