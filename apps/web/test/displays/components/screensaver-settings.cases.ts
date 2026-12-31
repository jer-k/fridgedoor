import { GetDisplayScreensaver } from "#displays/queries/get-display-screensaver";
import { defaultDisplayScreensaver, type DisplayScreensaver } from "@fridgedoor/domain/displays";
import { Effect, Layer } from "effect";
import { Case } from "effect/ui/testing";
import {
  SaveScreensaver,
  ScreensaverMessage,
  ScreensaverSettingsNoDeps,
} from "#displays/components/screensaver-settings";

export const screensaverProps = {
  id: "60fceb7f-feba-47b6-9c3e-d90040d62bb4",
  unavailable: false,
};

export const defaultScreensaver = {
  id: screensaverProps.id,
  version: 0,
  ...defaultDisplayScreensaver,
};

const preset = (initial: typeof DisplayScreensaver.Type) =>
  Layer.suspend(() => {
    let settings = initial;

    return Layer.mergeAll(
      GetDisplayScreensaver.toLayer(() => Effect.sync(() => settings)),
      SaveScreensaver.toLayer(({ id, payload }) =>
        Effect.sync(() => {
          settings = { ...payload, id, version: settings.version + 1 };

          return ScreensaverMessage.FinishedSave({ saved: settings, issue: null });
        }),
      ),
    );
  });

export const ScreensaverCases = Case.make(ScreensaverSettingsNoDeps, {
  disabled: { props: screensaverProps, layer: preset(defaultScreensaver) },
  enabled: {
    props: screensaverProps,
    layer: preset({ ...defaultScreensaver, enabled: true, version: 1 }),
  },
});
