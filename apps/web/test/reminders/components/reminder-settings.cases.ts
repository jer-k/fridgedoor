import { GetReminderSettings } from "#reminders/queries/get-reminder-settings";
import { defaultReminderOptions, type ReminderSettings } from "@fridgedoor/domain/reminders";
import { Effect, Layer } from "effect";
import { Case } from "effect/ui/testing";
import {
  ReminderSettingsMessage,
  ReminderSettingsNoDeps,
  SaveReminderSettings,
} from "#reminders/components/reminder-settings";

export const settingsProps = { id: "60fceb7f-feba-47b6-9c3e-d90040d62bb4", unavailable: false };

export const defaultSettings = { id: settingsProps.id, version: 0, ...defaultReminderOptions };

export const overnightSettings = {
  ...defaultSettings,
  enabled: true,
  version: 1,
  quietHours: { start: "22:00", end: "07:00" },
};

function preset(initial: typeof ReminderSettings.Type) {
  return Layer.suspend(() => {
    let settings = initial;

    return Layer.mergeAll(
      GetReminderSettings.toLayer(() => Effect.sync(() => settings)),
      SaveReminderSettings.toLayer(({ id, payload }) =>
        Effect.sync(() => {
          settings = { ...settings, ...payload, id, version: settings.version + 1 };

          return ReminderSettingsMessage.FinishedSave({ saved: settings, issue: null });
        }),
      ),
    );
  });
}

export const ReminderSettingsCases = Case.make(ReminderSettingsNoDeps, {
  off: { props: settingsProps, layer: preset(defaultSettings) },
  overnight: { props: settingsProps, layer: preset(overnightSettings) },
});
