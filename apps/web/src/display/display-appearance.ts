import { DisplayAppearance, type DisplayAppearanceWrite } from "@fridgedoor/domain/displays";
import { Context, Effect, Layer, Option, Predicate, Schema } from "effect";
import { DisplaysApi } from "../services/api.ts";
import {
  appearanceCacheStorageKey,
  DisplayReadFailed,
  readDisplayId,
} from "./display-preferences.ts";

const decodeCached = Schema.decodeUnknownOption(Schema.fromJsonString(DisplayAppearance));

export function readCachedAppearance(id: string) {
  try {
    const cached = decodeCached(window.localStorage.getItem(appearanceCacheStorageKey));

    return Option.isSome(cached) && cached.value.id === id ? cached.value : null;
  } catch {
    return null;
  }
}

const wrongDisplay = () => new DisplayReadFailed({ reason: "storage" });

/** A read started before another tab's save may arrive after that save. */
function rememberAppearance(appearance: typeof DisplayAppearance.Type, previousVersion?: number) {
  const { id } = appearance;

  if (readDisplayId() !== id) return Effect.fail(wrongDisplay());

  const cached = readCachedAppearance(id);

  if (cached !== null && cached.version > appearance.version && cached.version !== previousVersion)
    return Effect.succeed(cached);

  try {
    if (appearance.version === 0) {
      if (cached !== null) window.localStorage.removeItem(appearanceCacheStorageKey);
    } else {
      const encoded = JSON.stringify(appearance);

      if (window.localStorage.getItem(appearanceCacheStorageKey) !== encoded)
        window.localStorage.setItem(appearanceCacheStorageKey, encoded);
    }
  } catch {
    return Effect.succeed(appearance);
  }

  return Effect.succeed(appearance);
}

const make = Effect.gen(function* () {
  const { displays } = yield* DisplaysApi;

  const get = (id: string) =>
    Effect.suspend(() => {
      const previousVersion = readCachedAppearance(id)?.version;

      return displays.getAppearance({ params: { id } }).pipe(
        Effect.timeout("5 seconds"),
        Effect.mapError(() => new DisplayReadFailed({ reason: "server" })),
        Effect.flatMap((appearance) => rememberAppearance(appearance, previousVersion)),
      );
    });

  const save = (id: string, payload: typeof DisplayAppearanceWrite.Type) =>
    Effect.suspend(() =>
      readDisplayId() === id
        ? displays.updateAppearance({ params: { id }, payload }).pipe(
            Effect.timeout("5 seconds"),
            Effect.mapError((error) =>
              Predicate.isTagged("Conflict")(error)
                ? error
                : new DisplayReadFailed({ reason: "server" }),
            ),
            Effect.flatMap((appearance) => rememberAppearance(appearance)),
          )
        : Effect.fail(wrongDisplay()),
    );

  return { get, save };
});

export class DisplayAppearanceClient extends Context.Service<
  DisplayAppearanceClient,
  Effect.Success<typeof make>
>()("display/DisplayAppearanceClient") {
  static readonly layer = Layer.effect(this, make).pipe(Layer.provide(DisplaysApi.layer));
}
