import { reminderTiming, reminderTimingLabel } from "#domain/reminder-timing";
import { ReminderReadFailed } from "#queries/get-reminder-settings";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { KeepReminderFocus } from "../../src/reminders/reminder-focus.ts";
import {
  ActOnReminder,
  ReminderInboxMessage,
  ReminderInboxNoDeps,
} from "../../src/reminders/reminder-inbox.ts";
import {
  ReminderSettingsMessage,
  ReminderSettingsNoDeps,
  SaveReminderSettings,
} from "../../src/reminders/reminder-settings.ts";
import { activeInbox, inboxProps, sameTitle } from "./reminder-inbox.cases.ts";
import { defaultSettings, overnightSettings, settingsProps } from "./reminder-settings.cases.ts";

it.effect(
  "keeps overnight choices visible and blocks stale settings until the user reloads the saved version",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ReminderSettingsNoDeps, settingsProps);
      const lead = HtmlLocator.role("spinbutton", { name: "Minutes before an event" });
      const useSaved = HtmlLocator.role("button", { name: "Use saved settings" });
      const save = HtmlLocator.role("button", { name: "Save reminders" });

      scene
        .loaded("settings", overnightSettings)
        .expectMount(KeepReminderFocus({ controls: ["lead", "quiet"] }))
        .type(lead, "45");
      scene.loaded("settings", { ...overnightSettings, version: 2, eventLeadMinutes: 60 });
      scene.expect(lead).toHaveValue("45");
      scene.expect(save).toHaveAttributes({ "aria-disabled": "true" });
      scene.click(useSaved).resolve(HtmlCommand.Focus, { found: true });
      scene.expect(lead).toHaveValue("60");
    }),
);

it.effect("saves opt-in with the observed revision and keeps choices after a failed write", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReminderSettingsNoDeps, settingsProps);
    const toggle = HtmlLocator.role("checkbox", { name: "Enable reminders on this display" });
    const save = HtmlLocator.role("button", { name: "Save reminders" });

    scene
      .loaded("settings", defaultSettings)
      .expectMount(KeepReminderFocus({ controls: ["lead"] }))
      .click(toggle)
      .click(save);
    expect(scene.pending[0]?.command.args).toMatchObject({
      id: settingsProps.id,
      payload: { enabled: true, version: 0 },
    });
    scene.resolve(
      SaveReminderSettings,
      ReminderSettingsMessage.FinishedSave({ saved: null, issue: "unconfirmed" }),
    );
    scene
      .expect(HtmlLocator.role("alert"))
      .toHaveText("Couldn’t confirm the save. Your choices are still here.");
    scene.click(save);
    expect(scene.pending[0]?.command.args).toMatchObject({
      payload: { enabled: true, version: 0 },
    });
    scene.resolve(
      SaveReminderSettings,
      ReminderSettingsMessage.FinishedSave({
        saved: { ...defaultSettings, enabled: true, version: 1 },
        issue: null,
      }),
    );
  }),
);

it.effect("retries the same reminder operation and removes completed peer reminders", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReminderInboxNoDeps, inboxProps);
    const operationId = "42181081-e714-4740-9ec5-12f16550bf95";
    const chore = HtmlLocator.role("button", { name: "Dismiss Feed the cat" });

    const controls = activeInbox.items.map(({ reminderId }) => reminderId);

    scene.loaded("inbox", activeInbox).expectMount(KeepReminderFocus({ controls })).click(chore);
    expect(scene.pending[0]?.command.args).toMatchObject({
      action: "dismiss",
      version: null,
      operationId: null,
    });
    scene.resolve(
      ActOnReminder,
      ReminderInboxMessage.FinishedAction({
        notice: "unconfirmed",
        retry: {
          reminderId: "2".repeat(64),
          payload: { action: "dismiss", version: null, operationId },
        },
      }),
    );
    scene
      .loaded("inbox", activeInbox)
      .expectMount(KeepReminderFocus({ controls: [...controls, "refresh", "retry-action"] }));
    scene.click(HtmlLocator.role("button", { name: "Retry action" }));
    expect(scene.pending[0]?.command.args).toMatchObject({
      operationId,
      version: null,
      action: "dismiss",
    });
    scene.resolve(
      ActOnReminder,
      ReminderInboxMessage.FinishedAction({ notice: "dismissed", retry: null }),
    );
    scene
      .loaded("inbox", { ...activeInbox, items: [] })
      .expectMount(KeepReminderFocus({ controls: [] }));
    scene.expect(chore).toBeAbsent();
  }),
);

it.effect("hides stale rows after a failed read and restores fresh rows on recovery", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReminderInboxNoDeps, inboxProps);
    const chore = HtmlLocator.role("button", { name: "Dismiss Feed the cat" });

    const controls = activeInbox.items.map(({ reminderId }) => reminderId);

    scene.loaded("inbox", activeInbox).expectMount(KeepReminderFocus({ controls }));
    scene.expect(chore).toExist();
    scene
      .loadFailed("inbox", new ReminderReadFailed())
      .expectMount(KeepReminderFocus({ controls: ["refresh"] }));
    scene.expect(chore).toBeAbsent();
    scene.expect(HtmlLocator.role("alert")).toHaveText("Couldn’t load reminders.");
    scene.loaded("inbox", activeInbox).expectMount(KeepReminderFocus({ controls }));
    scene.expect(chore).toExist();
  }),
);

it.effect("names same-title actions by their start times in the effective zone", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReminderInboxNoDeps, { ...inboxProps, timeZone: "UTC" });
    const [early, later] = sameTitle;
    const timing = reminderTiming(activeInbox.timeZone);

    const name = (item: (typeof sameTitle)[number]) =>
      HtmlLocator.role("button", {
        name: `Dismiss ${item.title}. ${timing(item).map(reminderTimingLabel).join(". ")}`,
      });

    const first = name(early);
    const second = name(later);
    const controls = [early.reminderId, later.reminderId];

    scene
      .loaded("inbox", { ...activeInbox, items: sameTitle })
      .expectMount(KeepReminderFocus({ controls }));
    scene.expect(first).toExist();
    scene.expect(second).toExist();
    scene.click(first);
    expect(scene.pending[0]?.command.args).toMatchObject({
      reminderId: early.reminderId,
      action: "dismiss",
    });
    scene.resolve(
      ActOnReminder,
      ReminderInboxMessage.FinishedAction({ notice: "dismissed", retry: null }),
    );
    scene
      .loaded("inbox", { ...activeInbox, items: [later] })
      .expectMount(KeepReminderFocus({ controls: [later.reminderId] }));
    scene.expect(first).toBeAbsent();
    scene.expect(second).toExist();
  }),
);
