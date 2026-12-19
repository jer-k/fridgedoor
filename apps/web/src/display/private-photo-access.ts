import type { DisplayScreensaverCapability } from "@fridgedoor/domain/displays";
import { Context, Effect, Layer, Option, Stream } from "effect";
import { FetchHttpClient } from "effect/http";
import { DisplaysApi } from "../services/api.ts";
import { HouseholdConnection } from "../services/household-changes.ts";
import { displayIdStorageKey, readDisplayId } from "./display-preferences.ts";
import {
  readPhotos,
  setPhotoApproval,
  type PrivatePhotoCollection,
} from "./private-photo-store.ts";

type Capability = typeof DisplayScreensaverCapability.Type;

export class PrivatePhotoCapability extends Context.Service<
  PrivatePhotoCapability,
  {
    readonly get: (id: string) => Effect.Effect<Capability | null>;
    readonly changes: Stream.Stream<"ready" | "changed" | "disconnected">;
  }
>()("display/PrivatePhotoCapability") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const { displays } = yield* DisplaysApi;
      const changes = yield* HouseholdConnection;

      return {
        get: (id: string) =>
          displays.getScreensaverCapability({ params: { id } }).pipe(
            Effect.provideService(FetchHttpClient.RequestInit, { cache: "no-store" }),
            Effect.timeout("5 seconds"),
            Effect.orElseSucceed(() => null),
          ),
        changes,
      };
    }),
  ).pipe(Layer.provide([DisplaysApi.layer, HouseholdConnection.layer]));
}

export function allowsPrivatePhotos(capability: Capability | null, id: string, version: number) {
  return (
    capability?.id === id &&
    capability.version === version &&
    capability.enabled &&
    capability.privatePhotosAllowed
  );
}

/** Check every asynchronous result against the latest request, including after teardown. */
export function privatePhotoRequests() {
  let active: AbortController | undefined;

  return {
    invalidate() {
      active?.abort();
      active = undefined;
    },
    start() {
      active?.abort();
      active = new AbortController();

      return active.signal;
    },
  };
}

export interface PhotoAccess {
  readonly capability: Capability | null;
  readonly collection: PrivatePhotoCollection | null;
  readonly storageUnavailable: boolean;
}

const checkEveryMs = 10_000;

const freshForMs = 15_000;

const photoChangeChannel = "fridgedoor-private-photo-change";

/** Access stays inside this scope. Only Display ID and revision enter the Effect UI mount args. */
export function observePrivatePhotos(
  node: HTMLElement,
  id: string | null,
  settings: boolean,
  onUpdate: (access: PhotoAccess) => void,
) {
  return Effect.gen(function* () {
    const service = Option.getOrUndefined(yield* Effect.serviceOption(PrivatePhotoCapability));
    const document = node.ownerDocument;
    const view = document.defaultView;

    if (view === null) return null;

    const lifetime = new AbortController();
    const requests = privatePhotoRequests();

    const channel =
      typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(photoChangeChannel);

    let access: PhotoAccess = { capability: null, collection: null, storageUnavailable: false };
    let expires = 0;
    let expiryTimer: number | undefined;
    let pageActive = true;

    const eligible = () =>
      pageActive &&
      node.isConnected &&
      id !== null &&
      readDisplayId() === id &&
      document.visibilityState === "visible" &&
      view.navigator.onLine;

    const current = () => (eligible() && performance.now() < expires ? access.capability : null);

    const publish = (next: PhotoAccess) => {
      access = next;
      onUpdate(next);
    };

    const invalidate = () => {
      requests.invalidate();
      view.clearTimeout(expiryTimer);
      expires = 0;
      publish({ ...access, capability: null });
    };

    const refresh = async (urgent = true) => {
      if (lifetime.signal.aborted) return null;

      if (urgent) invalidate();

      const signal = requests.start();

      try {
        const before = await readPhotos(signal);

        if (signal.aborted) return null;

        const start = performance.now();

        const response =
          service !== undefined &&
          id !== null &&
          eligible() &&
          (settings || (before !== null && before !== "invalid"))
            ? await Effect.runPromise(service.get(id), { signal })
            : null;

        if (signal.aborted) return null;

        const stored = response === null ? before : await readPhotos(signal);

        if (signal.aborted) return null;

        const collection = stored === "invalid" ? null : stored;

        const capability =
          eligible() && response?.id === id && performance.now() < start + freshForMs
            ? response
            : null;

        view.clearTimeout(expiryTimer);
        expires = capability === null ? 0 : start + freshForMs;

        if (capability !== null) {
          expiryTimer = view.setTimeout(invalidate, Math.max(0, expires - performance.now()));
        }

        const revoked =
          collection !== null &&
          collection.approvedVersion !== null &&
          capability?.id === collection.displayId &&
          !allowsPrivatePhotos(capability, collection.displayId, collection.approvedVersion);

        const local = revoked ? { ...collection, approvedVersion: null } : collection;
        publish({ capability, collection: local, storageUnavailable: stored === "invalid" });

        if (revoked) {
          const disarm = AbortSignal.timeout(5000);
          const saved = await setPhotoApproval(disarm, collection, null, () => !disarm.aborted);

          if (saved && !lifetime.signal.aborted) channel?.postMessage(null);
        }

        return signal.aborted ? null : current();
      } catch {
        if (!signal.aborted) {
          invalidate();
          publish({ capability: null, collection: null, storageUnavailable: true });
        }

        return null;
      }
    };

    const recheck = () => {
      void refresh();
    };

    const storageChanged = ({ key }: StorageEvent) => {
      if (key === null || key === displayIdStorageKey) recheck();
    };

    const options = { signal: lifetime.signal };

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        lifetime.abort();
        requests.invalidate();
        view.clearTimeout(expiryTimer);
        view.clearInterval(interval);
        channel?.close();
      }),
    );

    document.addEventListener("visibilitychange", recheck, options);
    view.addEventListener(
      "pagehide",
      () => {
        pageActive = false;
        invalidate();
      },
      options,
    );
    view.addEventListener(
      "pageshow",
      () => {
        pageActive = true;
        recheck();
      },
      options,
    );
    view.addEventListener("focus", recheck, options);
    view.addEventListener("online", recheck, options);
    view.addEventListener("offline", invalidate, options);
    view.addEventListener("storage", storageChanged, options);
    channel?.addEventListener("message", recheck, options);

    const interval = view.setInterval(() => {
      if (eligible()) void refresh(false);
    }, checkEveryMs);

    if (service !== undefined) {
      yield* Stream.runForEach(service.changes, (event) =>
        Effect.sync(event === "disconnected" ? invalidate : recheck),
      ).pipe(Effect.forkScoped);
    }

    recheck();

    return {
      signal: lifetime.signal,
      current,
      refresh,
      notifyChange: () => {
        if (!lifetime.signal.aborted) channel?.postMessage(null);
      },
    };
  });
}
