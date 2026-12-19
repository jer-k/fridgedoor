import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlCommand } from "effect/ui/html";
import { Story } from "effect/ui/testing";
import {
  SaveScreensaver,
  ScreensaverMessage as Message,
  ScreensaverSettingsNoDeps,
} from "../../src/display/screensaver-settings.ts";
import { DisplayReadFailed } from "../../src/display/display-preferences.ts";
import { defaultScreensaver, screensaverProps } from "./screensaver-settings.cases.ts";

it.effect(
  "validates timings and keeps pending choices until an observed revision is reviewed",
  () =>
    Effect.gen(function* () {
      const story = yield* Story.make(ScreensaverSettingsNoDeps, screensaverProps);

      story.loaded("screensaver", defaultScreensaver);

      for (const idleSeconds of ["", "119", "3601", "120.5"]) {
        story
          .send(Message.EditedScreensaver({ enabled: true, idleSeconds }))
          .send(Message.SubmittedScreensaver())
          .expectNone();
      }

      story
        .send(Message.EditedScreensaver({ idleSeconds: "120", slideSeconds: "9" }))
        .send(Message.SubmittedScreensaver())
        .expectNone()
        .send(Message.EditedScreensaver({ slideSeconds: "10" }))
        .loaded("screensaver", { ...defaultScreensaver, version: 1, slideSeconds: 120 })
        .send(Message.SubmittedScreensaver())
        .send(Message.ClickedUseSaved({ version: 0 }))
        .send(Message.ClickedKeepDraft({ version: 0 }))
        .send(Message.SubmittedScreensaver())
        .expectNone();

      expect(story.model.draft).toEqual({
        version: 0,
        enabled: true,
        idleSeconds: "120",
        slideSeconds: "10",
      });

      story
        .send(Message.ClickedKeepDraft({ version: 1 }))
        .resolve(HtmlCommand.Focus, { found: true })
        .send(Message.SubmittedScreensaver())
        .resolve(HtmlCommand.Focus, { found: true })
        .expectExact(SaveScreensaver);

      expect(story.pending[0]?.command.args).toEqual({
        id: screensaverProps.id,
        payload: { version: 1, enabled: true, idleSeconds: 120, slideSeconds: 10 },
      });

      story
        .resolve(SaveScreensaver, Message.FinishedSave({ saved: null, issue: "conflict" }))
        .loaded("screensaver", { ...defaultScreensaver, version: 2, idleSeconds: 3600 })
        .send(Message.SubmittedScreensaver())
        .expectNone();

      expect(story.model.draft?.version).toBe(1);
      expect(story.model.issue).toBe("conflict");

      story
        .send(Message.ClickedKeepDraft({ version: 2 }))
        .resolve(HtmlCommand.Focus, { found: true })
        .send(Message.SubmittedScreensaver())
        .resolve(HtmlCommand.Focus, { found: true })
        .loadFailed("screensaver", new DisplayReadFailed({ reason: "server" }))
        .resolve(
          SaveScreensaver,
          Message.FinishedSave({
            saved: {
              ...defaultScreensaver,
              version: 3,
              enabled: true,
              idleSeconds: 120,
              slideSeconds: 10,
            },
            issue: null,
          }),
        )
        .expectNone();

      expect(story.model).toEqual({ draft: null, saving: false, issue: null });
    }),
);

it.effect("clears a draft matched by a peer save and continues to follow later peer settings", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ScreensaverSettingsNoDeps, screensaverProps);

    story
      .loaded("screensaver", defaultScreensaver)
      .send(Message.EditedScreensaver({ enabled: true }))
      .loaded("screensaver", { ...defaultScreensaver, enabled: true, version: 1 })
      .loaded("screensaver", { ...defaultScreensaver, slideSeconds: 10, version: 2 })
      .send(Message.SubmittedScreensaver())
      .expectNone();

    expect(story.model.draft).toBeNull();
  }),
);
