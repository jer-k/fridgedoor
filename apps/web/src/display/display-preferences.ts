import {
  DisplayId,
  DisplayPreferences,
  type DisplayWrite,
  type NightScheduleWrite,
  type TodayLayoutWrite,
} from "@fridgedoor/domain/displays";
import { Context, Effect, Layer, Option, Predicate, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { DisplaysApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import { readLegacyWallIdleReturn, wallIdleStorageKey } from "./wall-idle-preference.ts";

export const displayIdStorageKey = "fridgedoor.display-id";

export const appearanceCacheStorageKey = "fridgedoor.display-appearance";

export const displayCacheStorageKey = "fridgedoor.display-preferences";

const isDisplayId = Schema.is(DisplayId);

const decodeCached = Schema.decodeUnknownOption(Schema.fromJsonString(DisplayPreferences));

export function readDisplayId(): string | null {
  try {
    const id = window.localStorage.getItem(displayIdStorageKey);

    return isDisplayId(id) ? id : null;
  } catch {
    return null;
  }
}

export function readCachedDisplay() {
  try {
    const id = readDisplayId();
    const cached = decodeCached(window.localStorage.getItem(displayCacheStorageKey));

    return Option.isSome(cached) && cached.value.id === id ? cached.value : null;
  } catch {
    return null;
  }
}

/** A cache write is optional once the server has confirmed the preferences. */
function rememberDisplay(
  display: typeof DisplayPreferences.Type,
  previousVersion: number | undefined,
) {
  if (readDisplayId() !== display.id) return display;

  const cached = readCachedDisplay();

  if (cached !== null && cached.version > display.version && cached.version !== previousVersion) {
    return cached;
  }

  try {
    if (display.version > 0) {
      const serialized = JSON.stringify(display);

      if (window.localStorage.getItem(displayCacheStorageKey) !== serialized) {
        window.localStorage.setItem(displayCacheStorageKey, serialized);
      }

      window.localStorage.removeItem(wallIdleStorageKey);
    } else if (cached !== null) {
      window.localStorage.removeItem(displayCacheStorageKey);
    }
  } catch {
    return display;
  }

  return display;
}

export class DisplayReadFailed extends Schema.TaggedError<
  DisplayReadFailed,
  { readonly brand: unique symbol }
>()("DisplayReadFailed", {
  reason: Schema.Literals(["storage", "server"]),
}) {}

export const ensureDisplayId = Effect.try({
  try: () => {
    const existing = readDisplayId();

    if (existing !== null) return existing;

    const id = SecureRandom.uuidV4Unsafe();
    window.localStorage.setItem(displayIdStorageKey, id);

    const stored = readDisplayId();

    if (stored === null) throw new Error("Display ID could not be stored");

    return stored;
  },
  catch: () => new DisplayReadFailed({ reason: "storage" }),
});

const serverUnavailable = () => new DisplayReadFailed({ reason: "server" });

const make = Effect.gen(function* () {
  const api = yield* DisplaysApi;
  const household = yield* HouseholdChanges;

  const read = Effect.fnUntraced(
    function* (id: string) {
      const previousVersion = readCachedDisplay()?.version;
      const params = { id };
      const current = yield* api.displays.get({ params });
      const legacy = readLegacyWallIdleReturn();

      if (current.version !== 0 || legacy === null)
        return rememberDisplay(current, previousVersion);

      const { launch, density, version } = current;

      const migrated = yield* api.displays
        .update({ params, payload: { launch, density, version, wallIdleReturn: legacy } })
        .pipe(Effect.catchTag("Conflict", () => api.displays.get({ params })));

      return rememberDisplay(migrated, previousVersion);
    },
    Effect.timeout("5 seconds"),
    Effect.mapError(serverUnavailable),
  );

  const get = ensureDisplayId.pipe(Effect.flatMap(read));

  const save = (id: string, payload: typeof DisplayWrite.Type) =>
    Effect.suspend(() => {
      const previousVersion = readCachedDisplay()?.version;

      return readDisplayId() === id
        ? api.displays.update({ params: { id }, payload }).pipe(
            Effect.map((display) => rememberDisplay(display, previousVersion)),
            Effect.timeout("5 seconds"),
            Effect.mapError((error) =>
              Predicate.isTagged("Conflict")(error) ? error : serverUnavailable(),
            ),
          )
        : Effect.fail(new DisplayReadFailed({ reason: "storage" }));
    });

  const getNightSchedule = ensureDisplayId.pipe(
    Effect.flatMap((id) =>
      api.displays
        .getNightSchedule({ params: { id } })
        .pipe(Effect.timeout("5 seconds"), Effect.mapError(serverUnavailable)),
    ),
  );

  const saveNightSchedule = (id: string, payload: typeof NightScheduleWrite.Type) =>
    Effect.suspend(() =>
      readDisplayId() === id
        ? api.displays.updateNightSchedule({ params: { id }, payload }).pipe(
            Effect.timeout("5 seconds"),
            Effect.mapError((error) =>
              Predicate.isTagged("Conflict")(error) ? error : serverUnavailable(),
            ),
          )
        : Effect.fail(new DisplayReadFailed({ reason: "storage" })),
    );

  const changes = Stream.suspend(() =>
    typeof window === "undefined"
      ? household
      : Stream.mergeAll(
          [
            household,
            Stream.fromEventListener(window, "online").pipe(Stream.as("ready" as const)),
            Stream.fromEventListener<StorageEvent>(window, "storage").pipe(
              Stream.filter(
                ({ key }) =>
                  key === null ||
                  key === displayIdStorageKey ||
                  key === displayCacheStorageKey ||
                  key === appearanceCacheStorageKey,
              ),
              Stream.as("ready" as const),
            ),
          ],
          { concurrency: "unbounded" },
        ),
  );

  const getTodayLayout = ensureDisplayId.pipe(
    Effect.flatMap((id) =>
      api.displays.getTodayLayout({ params: { id } }).pipe(
        Effect.timeout("5 seconds"),
        Effect.mapError(serverUnavailable),
        Effect.filterOrFail(
          (layout) => layout.id === id && readDisplayId() === id,
          () => new DisplayReadFailed({ reason: "storage" }),
        ),
      ),
    ),
  );

  const saveTodayLayout = (id: string, payload: typeof TodayLayoutWrite.Type) =>
    Effect.suspend(() =>
      readDisplayId() === id
        ? api.displays.updateTodayLayout({ params: { id }, payload }).pipe(
            Effect.timeout("5 seconds"),
            Effect.filterOrFail(
              (layout) => layout.id === id && readDisplayId() === id,
              () => new DisplayReadFailed({ reason: "storage" }),
            ),
            Effect.mapError((error) =>
              Predicate.isTagged("Conflict")(error) ? error : serverUnavailable(),
            ),
          )
        : Effect.fail(new DisplayReadFailed({ reason: "storage" })),
    );

  return {
    get,
    save,
    getNightSchedule,
    saveNightSchedule,
    getTodayLayout,
    saveTodayLayout,
    changes,
  };
});

export class DisplayClient extends Context.Service<DisplayClient, Effect.Success<typeof make>>()(
  "services/DisplayClient",
) {
  static readonly layer = Layer.effect(this, make).pipe(
    Layer.provide(HouseholdChanges.layer),
    Layer.provide(DisplaysApi.layer),
  );
}
