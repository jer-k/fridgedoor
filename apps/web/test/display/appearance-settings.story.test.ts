import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlCommand } from "effect/ui/html";
import { Story } from "effect/ui/testing";
import {
  AppearanceMessage as Message,
  AppearanceSettingsNoDeps,
  SaveAppearance,
} from "../../src/display/appearance-settings.ts";
import { appearanceProps, displayId, orchardAppearance } from "./appearance-settings.cases.ts";

it.effect("requires review of a newer revision before resubmitting a draft", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(AppearanceSettingsNoDeps, appearanceProps);

    story
      .loaded("appearance", orchardAppearance)
      .send(Message.SelectedPalette({ palette: "plum" }))
      .loaded("appearance", {
        ...orchardAppearance,
        version: 1,
        colorScheme: "dark",
        palette: "slate",
      })
      .send(Message.SubmittedAppearance())
      .expectNone();

    expect(story.model.draft).toMatchObject({ version: 0, colorScheme: "system", palette: "plum" });

    story
      .send(Message.ClickedKeepChoices({ version: 0 }))
      .send(Message.SubmittedAppearance())
      .expectNone()
      .send(Message.ClickedKeepChoices({ version: 1 }))
      .resolve(HtmlCommand.Focus, { found: true })
      .send(Message.SubmittedAppearance())
      .expectExact(HtmlCommand.Focus, SaveAppearance)
      .resolve(HtmlCommand.Focus, { found: true });

    expect(story.pending[0]?.command.args).toEqual({
      id: displayId,
      payload: { version: 1, colorScheme: "system", palette: "plum" },
    });

    story.resolve(SaveAppearance, Message.FinishedSave({ appearance: null, issue: "unconfirmed" }));

    expect(story.model.draft).toMatchObject({ version: 1, colorScheme: "system", palette: "plum" });

    story.send(Message.ClickedUseSaved()).resolve(HtmlCommand.Focus, { found: true }).expectNone();

    expect(story.model.draft).toBeNull();
  }),
);

it.effect("does not revive a reverted or remotely satisfied draft on the next update", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(AppearanceSettingsNoDeps, appearanceProps);

    story
      .loaded("appearance", orchardAppearance)
      .send(Message.SelectedScheme({ colorScheme: "dark" }))
      .send(Message.SelectedScheme({ colorScheme: "system" }));
    expect(story.model.draft).toBeNull();

    story
      .send(Message.SelectedPalette({ palette: "plum" }))
      .loaded("appearance", { ...orchardAppearance, version: 1, palette: "plum" })
      .loaded("appearance", { ...orchardAppearance, version: 2, palette: "cider" });
    expect(story.model.draft).toBeNull();
  }),
);

it.effect("clears an unconfirmed draft once the saved choices arrive", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(AppearanceSettingsNoDeps, appearanceProps);

    story
      .loaded("appearance", orchardAppearance)
      .send(Message.SelectedPalette({ palette: "plum" }))
      .send(Message.SubmittedAppearance())
      .resolve(HtmlCommand.Focus, { found: true })
      .resolve(SaveAppearance, Message.FinishedSave({ appearance: null, issue: "unconfirmed" }))
      .loaded("appearance", { ...orchardAppearance, palette: "plum", version: 1 });

    expect(story.model.draft).toBeNull();
    expect(story.model.issue).toBeNull();
  }),
);

it.effect("takes new choices once the saved appearance confirms a save still in flight", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(AppearanceSettingsNoDeps, appearanceProps);
    const saved = { ...orchardAppearance, palette: "plum" as const, version: 1 };

    story
      .loaded("appearance", orchardAppearance)
      .send(Message.SelectedPalette({ palette: "plum" }))
      .send(Message.SubmittedAppearance())
      .resolve(HtmlCommand.Focus, { found: true })
      .loaded("appearance", saved)
      .send(Message.SelectedPalette({ palette: "slate" }))
      .resolve(SaveAppearance, Message.FinishedSave({ appearance: saved, issue: null }));

    expect(story.model.saving).toBe(false);
    expect(story.model.draft).toMatchObject({ version: 1, palette: "slate" });
  }),
);
