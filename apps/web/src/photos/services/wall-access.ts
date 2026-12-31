import { Context, Effect, Layer, Predicate, Redacted, Result, Schema } from "effect";
import { DisplayPairingApi, DisplaysApi, WallPhotosApi } from "#api/services/api";
import { PairingProofStore } from "#displays/services/pairing-proof";
import { readDisplayId } from "#displays/services/display-preferences";
import {
  cachedSlide,
  withoutAlbum,
  fresh,
  freshKey,
  offlineLimit,
  replaceTrust,
  trust,
  type Trust,
} from "./wall-cache.ts";

export const Offer = Schema.Struct({
  linkId: Schema.String,
  epoch: Schema.NullOr(Schema.String),
  grantId: Schema.String,
  requiresCode: Schema.Boolean,
  name: Schema.NullOr(Schema.String),
  version: Schema.Natural,
  active: Schema.Boolean,
  offline: Schema.Boolean,
});

type Offer = typeof Offer.Type;

const read = Effect.tryPromise(trust);

const save = (old: Trust | null, next: Trust | null) =>
  Effect.tryPromise((signal) => replaceTrust(signal, old, next));

const offline = "Couldn’t reach the library. Check the connection and try again.";

const denied = "No album is waiting. Ask an administrator to assign one to this display.";

const pairFirst = "Link this browser under Display pairing first.";

const changed = "The assignment or display changed. Check again before approving.";

const make = Effect.gen(function* () {
  const { wallPhotos } = yield* WallPhotosApi;
  const { displayPairing } = yield* DisplayPairingApi;
  const { displays } = yield* DisplaysApi;
  const store = yield* PairingProofStore;
  const proof = (id: string) => store.change(id, (saved) => saved);

  const payload = (record: Trust, token: Redacted.Redacted<string>, grantId: string) => ({
    id: record.id,
    linkId: record.linkId,
    grantId,
    key: Redacted.make(record.key),
    token,
  });

  const discard = (record: Trust) => save(record, withoutAlbum(record));

  const current = Effect.fnUntraced(function* (id: string) {
    const record = yield* read;

    if (!record) return null;

    if (record.id !== id || readDisplayId() !== id) {
      if (readDisplayId() === id) yield* save(record, null);

      return null;
    }

    const pair = yield* proof(id);

    if (!pair || record.generation !== pair.generation) {
      yield* save(record, null);

      return null;
    }

    return { record, token: pair.token };
  });

  /** No HTTP traffic without a prior approval. A refused grant clears only household bytes. */
  const refresh = Effect.fnUntraced(function* (id: string, afterAccept = false) {
    const active = yield* current(id);

    if (!active) return null;
    const { record, token } = active;

    if (!record.grantId) return null;
    const checked = Date.now();

    if (!afterAccept && record.pendingUntil > checked && record.pendingUntil <= checked + 10000)
      return null;

    const result = yield* wallPhotos
      .album({ payload: payload(record, token, record.grantId) })
      .pipe(Effect.timeout("4 seconds"), Effect.result);

    if (Result.isFailure(result)) {
      if (Predicate.isTagged(result.failure, "AdminForbidden")) {
        yield* discard(record);

        return null;
      }

      if (!fresh(record) || !record.offline) {
        if (record.manifest)
          yield* save(record, { ...record, epoch: freshKey(), manifest: null, checked: 0 });

        return null;
      }

      return record;
    }

    const manifest = result.success;

    if (manifest.grantId !== record.grantId || Date.now() < checked || Date.now() - checked > 5000)
      return null;
    const unchanged = record.manifest?.revision === manifest.revision;

    const next = {
      ...record,
      pendingUntil: 0,
      manifest,
      checked,
      epoch: unchanged ? record.epoch : freshKey(),
    };

    return yield* save(record, next);
  });

  const inspect = Effect.fnUntraced(function* (id: string) {
    const pair = yield* proof(id);

    if (!pair || readDisplayId() !== id) return yield* Effect.fail(pairFirst);

    const linked = yield* displayPairing
      .status({ payload: { id, token: pair.token } })
      .pipe(Effect.timeout("5 seconds"));

    if (linked.state !== "linked") return yield* Effect.fail(pairFirst);
    const { linkId } = linked;

    const settings = yield* displays
      .getScreensaverCapability({ params: { id } })
      .pipe(Effect.timeout("5 seconds"));

    if (!settings.enabled || settings.id !== id)
      return yield* Effect.fail("Enable and save the photo screensaver on this browser first.");
    const accepted = yield* refresh(id);

    if (accepted?.manifest && accepted.linkId === linkId && accepted.grantId) {
      return {
        linkId,
        grantId: accepted.grantId,
        epoch: accepted.epoch,
        requiresCode: false,
        name: accepted.manifest.name,
        version: settings.version,
        active: accepted.version === settings.version,
        offline: accepted.offline,
      };
    }

    const record = yield* read;
    const key = record?.linkId === linkId ? Redacted.make(record.key) : null;

    const offer = yield* wallPhotos
      .offer({ payload: { id, linkId, token: pair.token, key } })
      .pipe(Effect.timeout("5 seconds"));

    if (!offer) return yield* Effect.fail(denied);

    return {
      ...offer,
      epoch: record?.epoch ?? null,
      linkId,
      version: settings.version,
      active: false,
      offline: false,
    };
  });

  const accept = Effect.fnUntraced(function* (
    id: string,
    offer: Offer,
    code: Redacted.Redacted<string> | null,
    allowOffline: boolean,
  ) {
    const previous = yield* read;

    if ((previous?.epoch ?? null) !== offer.epoch) return yield* Effect.fail(changed);
    const pair = yield* proof(id);

    if (!pair || readDisplayId() !== id) return yield* Effect.fail(pairFirst);
    const same = previous?.linkId === offer.linkId && previous.generation === pair.generation;

    if (!same && !offer.requiresCode) return yield* Effect.fail(changed);

    const settings = yield* displays
      .getScreensaverCapability({ params: { id } })
      .pipe(Effect.timeout("5 seconds"));

    if (!settings.enabled || settings.version !== offer.version) return yield* Effect.fail(changed);

    const next: Trust = {
      id,
      linkId: offer.linkId,
      key: same && !offer.requiresCode ? previous.key : freshKey(),
      epoch: freshKey(),
      generation: pair.generation,
      grantId: offer.grantId,
      version: offer.version,
      offline: allowOffline,
      pendingUntil: Date.now() + 10000,
      manifest: null,
      checked: 0,
    };

    const auth = payload(next, pair.token, offer.grantId);
    yield* save(previous, next);

    if (!same || previous.grantId !== offer.grantId || !previous.manifest) {
      yield* wallPhotos
        .accept({ payload: { ...auth, code } })
        .pipe(Effect.timeout("6 seconds"), Effect.result);
    }

    const renewed = yield* refresh(id, true);

    if (!renewed?.manifest || renewed.grantId !== offer.grantId)
      return yield* Effect.fail(
        "Couldn’t confirm approval. Check the album and code again. Ask for a new code after 10 minutes or 8 attempts.",
      );

    return {
      ...offer,
      name: renewed.manifest.name,
      epoch: renewed.epoch,
      active: true,
      offline: allowOffline,
      requiresCode: false,
    };
  });

  const stop = Effect.fnUntraced(function* (id: string, epoch: string) {
    const record = yield* read;

    if (!record || record.id !== id || record.epoch !== epoch) return yield* Effect.fail(changed);
    yield* save(record, null);
    const grantId = record.grantId;

    if (!grantId) return;
    const pair = yield* proof(id);

    if (pair && pair.generation === record.generation)
      yield* wallPhotos.stop({ payload: payload(record, pair.token, grantId) }).pipe(
        Effect.timeout("5 seconds"),
        Effect.mapError(
          () =>
            "Removed from this browser. Ask an administrator to revoke the server assignment before assigning again.",
        ),
      );
  });

  const slide = Effect.fnUntraced(function* (record: Trust, photoId: string) {
    const { manifest, grantId } = record;

    if (!manifest || !grantId || !fresh(record) || !manifest.photos.includes(photoId)) return null;
    const cache = record.offline && manifest.photos.slice(0, offlineLimit).includes(photoId);

    if (cache) {
      const found = yield* Effect.tryPromise((signal) => cachedSlide(signal, record, photoId));

      if (found) return found;
    }

    const active = yield* current(record.id);

    if (active?.record.epoch !== record.epoch) return null;

    const response = yield* wallPhotos
      .slide({
        payload: {
          ...payload(record, active.token, grantId),
          photoId,
          revision: manifest.revision,
        },
      })
      .pipe(Effect.timeout("4 seconds"), Effect.result);

    if (Result.isFailure(response)) {
      if (Predicate.isTagged(response.failure, "AdminForbidden")) yield* refresh(record.id);

      return null;
    }

    const bytes = Uint8Array.from(atob(Redacted.value(response.success.jpeg)), (c) =>
      c.charCodeAt(0),
    ).buffer;

    if (cache)
      yield* Effect.tryPromise((signal) => cachedSlide(signal, record, photoId, bytes)).pipe(
        Effect.result,
      );

    return bytes;
  });

  return { inspect, accept, refresh, stop, slide, current };
});

export const wallFailure = <E>(error: E) =>
  Predicate.isString(error) && error !== "storage"
    ? error
    : error === "storage"
      ? "This browser’s photo storage is unavailable."
      : offline;

export class WallAccess extends Context.Service<WallAccess, Effect.Success<typeof make>>()(
  "photos/WallAccess",
) {
  static readonly layer = Layer.effect(this, make).pipe(
    Layer.provide([
      WallPhotosApi.layer,
      DisplayPairingApi.layer,
      DisplaysApi.layer,
      PairingProofStore.layer,
    ]),
  );
}
