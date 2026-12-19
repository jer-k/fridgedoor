import type { DisplayScreensaverWrite } from "@fridgedoor/domain/displays";
import { Context, Effect, Layer, Predicate } from "effect";
import { DisplaysApi } from "../services/api.ts";
import { DisplayReadFailed, readDisplayId } from "./display-preferences.ts";

const unavailable = () => new DisplayReadFailed({ reason: "server" });

const make = Effect.map(DisplaysApi, ({ displays }) => ({
  get: (id: string) =>
    displays
      .getScreensaver({ params: { id } })
      .pipe(Effect.timeout("5 seconds"), Effect.mapError(unavailable)),
  save: (id: string, payload: typeof DisplayScreensaverWrite.Type) =>
    Effect.suspend(() =>
      readDisplayId() === id
        ? displays.updateScreensaver({ params: { id }, payload }).pipe(
            Effect.timeout("5 seconds"),
            Effect.mapError((error) =>
              Predicate.isTagged("Conflict")(error) ? error : unavailable(),
            ),
          )
        : Effect.fail(new DisplayReadFailed({ reason: "storage" })),
    ),
}));

export class DisplayScreensaverClient extends Context.Service<
  DisplayScreensaverClient,
  Effect.Success<typeof make>
>()("display/DisplayScreensaverClient") {
  static readonly layer = Layer.effect(this, make).pipe(Layer.provide(DisplaysApi.layer));
}
