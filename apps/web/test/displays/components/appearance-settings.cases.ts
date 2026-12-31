import { GetDisplayAppearance } from "#displays/queries/get-display-appearance";
import { defaultDisplayAppearance, type DisplayAppearance } from "@fridgedoor/domain/displays";
import { Effect, Layer } from "effect";
import { Case } from "effect/ui/testing";
import {
  AppearanceMessage,
  AppearanceSettingsNoDeps,
  SaveAppearance,
} from "#displays/components/appearance-settings";

export const displayId = "60fceb7f-feba-47b6-9c3e-d90040d62bb4";

export const orchardAppearance = { id: displayId, version: 0, ...defaultDisplayAppearance };

const preset = (initial: typeof DisplayAppearance.Type) =>
  Layer.suspend(() => {
    let appearance = initial;

    return Layer.mergeAll(
      GetDisplayAppearance.toLayer(() => Effect.sync(() => appearance)),
      SaveAppearance.toLayer(({ id, payload }) =>
        Effect.sync(() => {
          appearance = { ...payload, id, version: appearance.version + 1 };

          return AppearanceMessage.FinishedSave({ appearance, issue: null });
        }),
      ),
    );
  });

export const appearanceProps = {
  id: displayId,
  unavailable: false,
  fallback: defaultDisplayAppearance,
};

export const AppearanceCases = Case.make(AppearanceSettingsNoDeps, {
  orchard: { props: appearanceProps, layer: preset(orchardAppearance) },
  plum: {
    props: appearanceProps,
    layer: preset({ id: displayId, version: 1, colorScheme: "dark", palette: "plum" }),
  },
});
