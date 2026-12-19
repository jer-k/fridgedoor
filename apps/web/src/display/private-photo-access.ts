import type { DisplayScreensaverCapability } from "@fridgedoor/domain/displays";
import { Context, Effect, Layer, Option, Stream } from "effect";
import { FetchHttpClient } from "effect/http";
import { DisplaysApi } from "../services/api.ts";
import { HouseholdConnection } from "../services/household-changes.ts";
import { displayIdStorageKey, readDisplayId } from "./display-preferences.ts";
import { readPhotos, setPhotoApproval, type PhotoStorage } from "./private-photo-store.ts";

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

/** Supersession wakes waiters even if the interrupted reply is still held. */
export function privatePhotoChecks() {
  let pending: { readonly controller: AbortController; readonly done: Promise<void> } | undefined;

  const invalidate = () => {
    pending?.controller.abort();
    pending = undefined;
  };

  return {
    invalidate,
    pending: () => pending !== undefined,
    start(check: (signal: AbortSignal) => Promise<void>) {
      invalidate();
      const controller = new AbortController();
      const { promise: done, resolve } = Promise.withResolvers<void>();
      const request = { controller, done };
      pending = request;
      controller.signal.addEventListener("abort", () => resolve(), { once: true });

      const settle = () => {
        if (pending === request) pending = undefined;

        resolve();
      };

      void check(controller.signal).then(settle, settle);
    },
    async wait(signal: AbortSignal) {
      const { promise: cancelled, resolve } = Promise.withResolvers<void>();
      const cancel = () => resolve();
      signal.addEventListener("abort", cancel, { once: true });

      try {
        while (pending !== undefined && !signal.aborted) {
          await Promise.race([pending.done, cancelled]);
        }

        signal.throwIfAborted();
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    },
  };
}

export interface PhotoAccess {
  readonly capability: Capability | null;
  readonly storage: PhotoStorage | null;
  readonly storageUnavailable: boolean;
  readonly checking: boolean;
}

const checkEveryMs = 10_000;

const freshForMs = 15_000;

const clockToleranceMs = 1_500;

const photoChangeChannel = "fridgedoor-private-photo-change";

const photoTime = () => ({ wall: Date.now(), monotonic: performance.now() });

/** Some browsers pause the monotonic clock during system sleep. */
export function freshPhotoCheck(
  start: ReturnType<typeof photoTime>,
  now: ReturnType<typeof photoTime>,
) {
  const wall = now.wall - start.wall;
  const monotonic = now.monotonic - start.monotonic;

  return (
    wall >= 0 &&
    monotonic >= 0 &&
    wall < freshForMs &&
    monotonic < freshForMs &&
    Math.abs(wall - monotonic) < clockToleranceMs
  );
}

function openPhotoChannel() {
  try {
    return new BroadcastChannel(photoChangeChannel);
  } catch {
    return null;
  }
}

/** The notification carries no data and can outlive the mount that started the write. */
export function notifyPrivatePhotoChange() {
  const channel = openPhotoChannel();
  channel?.postMessage(null);
  channel?.close();
}

/** Keep browser storage and permission checks inside the mount scope. */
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
    const checks = privatePhotoChecks();
    const channel = openPhotoChannel();

    let access: PhotoAccess = {
      capability: null,
      storage: null,
      storageUnavailable: false,
      checking: false,
    };

    let lease: {
      readonly capability: Capability;
      readonly start: ReturnType<typeof photoTime>;
    } | null = null;

    let lastFrame: ReturnType<typeof photoTime> | null = null;
    let watch: number | undefined;
    let pageActive = true;
    let poll = false;

    const eligible = () =>
      !lifetime.signal.aborted &&
      pageActive &&
      node.isConnected &&
      id !== null &&
      readDisplayId() === id &&
      document.visibilityState === "visible" &&
      view.navigator.onLine;

    const clockIsFresh = (now: ReturnType<typeof photoTime>) =>
      lease !== null &&
      freshPhotoCheck(lease.start, now) &&
      (lastFrame === null ||
        (now.monotonic - lastFrame.monotonic < clockToleranceMs &&
          freshPhotoCheck(lastFrame, now)));

    const leaseIsFresh = () => clockIsFresh(photoTime()) && eligible();

    const current = () =>
      leaseIsFresh() && !(settings && access.checking) ? (lease?.capability ?? null) : null;

    const publish = (next: PhotoAccess) => {
      access = next;
      onUpdate(next);
    };

    const clearLease = () => {
      lease = null;
      lastFrame = null;

      if (watch !== undefined) view.cancelAnimationFrame(watch);

      watch = undefined;
    };

    const invalidate = () => {
      checks.invalidate();
      clearLease();
      publish({ ...access, capability: null, checking: false });
    };

    const refresh = (mode: "check" | "poll" | "local" = "check") => {
      if (lifetime.signal.aborted) return;

      const clear = mode !== "poll" || (lease !== null && !leaseIsFresh());

      if (clear) clearLease();

      if (settings || clear) publish({ ...access, checking: true });

      checks.start(async (superseded) => {
        const signal = AbortSignal.any([superseded, AbortSignal.timeout(8000)]);

        try {
          const before = await readPhotos(signal);
          signal.throwIfAborted();

          if (settings) {
            publish({
              ...access,
              storage: before,
              storageUnavailable: before.collection === "invalid",
            });
          }

          const start = photoTime();

          const response =
            mode !== "local" &&
            service !== undefined &&
            id !== null &&
            eligible() &&
            before.collection !== "invalid" &&
            (settings ||
              (before.collection?.displayId === id && before.collection.approvedVersion !== null))
              ? await Effect.runPromise(service.get(id), { signal })
              : null;

          signal.throwIfAborted();

          const storage = response === null ? before : await readPhotos(signal);
          signal.throwIfAborted();

          if (lastFrame !== null && !leaseIsFresh()) {
            refresh();

            return;
          }

          const collection = storage.collection;
          const storageUnavailable = collection === "invalid";

          const capability =
            !storageUnavailable &&
            eligible() &&
            response?.id === id &&
            freshPhotoCheck(start, photoTime())
              ? response
              : null;

          clearLease();
          poll =
            capability === null
              ? mode !== "local" &&
                collection !== "invalid" &&
                collection?.displayId === id &&
                collection.approvedVersion !== null
              : capability.privatePhotosAllowed && (settings || collection !== null);

          if (capability !== null) lease = { capability, start };

          if (
            !settings &&
            collection !== null &&
            collection !== "invalid" &&
            collection.approvedVersion !== null &&
            allowsPrivatePhotos(capability, collection.displayId, collection.approvedVersion)
          ) {
            let checkedAt = performance.now();

            const monitor = () => {
              const now = photoTime();
              const verifyDisplay = now.monotonic - checkedAt >= 250;

              if (!clockIsFresh(now) || (verifyDisplay && !eligible())) {
                refresh();

                return;
              }

              if (verifyDisplay) checkedAt = now.monotonic;

              lastFrame = now;
              watch = view.requestAnimationFrame(monitor);
            };

            lastFrame = photoTime();
            watch = view.requestAnimationFrame(monitor);
          }

          const revoked =
            collection !== null &&
            collection !== "invalid" &&
            collection.approvedVersion !== null &&
            capability?.id === collection.displayId &&
            !allowsPrivatePhotos(capability, collection.displayId, collection.approvedVersion);

          publish({ capability, storage, storageUnavailable, checking: false });

          if (revoked) {
            const disarm = AbortSignal.timeout(5000);
            const saved = await setPhotoApproval(disarm, collection, null, () => !disarm.aborted);

            if (saved) notifyPrivatePhotoChange();
          }
        } catch {
          if (superseded.aborted) return;

          clearLease();
          poll = false;
          publish({ ...access, capability: null, storageUnavailable: true, checking: false });
        }
      });
    };

    const recheck = () => refresh();

    const disconnect = () => {
      invalidate();

      if (settings) refresh("local");
    };

    const storageChanged = ({ key }: StorageEvent) => {
      if (key === null || key === displayIdStorageKey) recheck();
    };

    const options = { signal: lifetime.signal };

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        lifetime.abort();
        checks.invalidate();
        clearLease();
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
    view.addEventListener("offline", disconnect, options);
    view.addEventListener("storage", storageChanged, options);
    channel?.addEventListener("message", recheck, options);

    const refreshWhileAllowed = () => {
      if (poll && !checks.pending() && eligible()) refresh("poll");
    };

    const interval = view.setInterval(refreshWhileAllowed, checkEveryMs);

    if (service !== undefined) {
      yield* Stream.runForEach(service.changes, (event) =>
        Effect.sync(event === "disconnected" ? disconnect : recheck),
      ).pipe(Effect.forkScoped);
    }

    recheck();

    return {
      signal: lifetime.signal,
      current,
      checking: () => access.checking,
      refresh,
      refreshWhileAllowed,
      wait: checks.wait,
    };
  });
}
