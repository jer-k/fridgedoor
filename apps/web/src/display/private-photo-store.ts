import { DisplayId, DisplayVersion } from "@fridgedoor/domain/displays";
import { Schema } from "effect";
import { photoLimit, storedBytes } from "./private-photo-images.ts";

const databaseName = "fridgedoor-private-photos";

const storeName = "screensaver";

const collectionKey = "photos";

const revisionKey = "revision";

/** WebKit can reject Blob writes in private browsing. Store only the resized JPEG bytes. */
const PrivatePhotoCollection = Schema.Struct({
  displayId: DisplayId,
  selection: Schema.String,
  approvedVersion: Schema.NullOr(DisplayVersion),
  photos: Schema.Array(
    Schema.instanceOf(ArrayBuffer).check(
      Schema.makeFilter((photo) => photo.byteLength > 0 && photo.byteLength <= storedBytes),
    ),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(photoLimit)),
});

export type PrivatePhotoCollection = typeof PrivatePhotoCollection.Type;

const isCollection = Schema.is(PrivatePhotoCollection);

const isRevision = Schema.is(Schema.String);

export interface PhotoStorage {
  readonly revision: string | null;
  readonly collection: PrivatePhotoCollection | "invalid" | null;
}

const newRevision = () => crypto.getRandomValues(new Uint32Array(4)).join("-");

function open(signal: AbortSignal) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    signal.throwIfAborted();
    const request = indexedDB.open(databaseName, 1);
    let failed = false;

    const fail = () => {
      failed = true;
      signal.removeEventListener("abort", fail);
      reject(new Error("Browser photo storage unavailable"));
    };

    signal.addEventListener("abort", fail, { once: true });
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onblocked = fail;
    request.onerror = fail;
    request.onsuccess = () => {
      signal.removeEventListener("abort", fail);
      const database = request.result;
      database.onversionchange = () => database.close();

      if (failed) database.close();
      else resolve(database);
    };
  });
}

/** A single origin-local collection bounds storage and supports removal without a Display ID. */
async function transactPhotos<A>(
  signal: AbortSignal,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore, settle: (value: A) => void) => void,
) {
  const database = await open(signal);

  try {
    signal.throwIfAborted();

    return await new Promise<A>((resolve, reject) => {
      const transaction = database.transaction(storeName, mode);
      let result: A;

      const abort = () => {
        try {
          transaction.abort();
        } catch {
          return;
        }
      };

      signal.addEventListener("abort", abort, { once: true });
      transaction.oncomplete = () => {
        signal.removeEventListener("abort", abort);
        resolve(result);
      };

      transaction.onabort = () => {
        signal.removeEventListener("abort", abort);
        reject(new Error("Browser photo storage transaction failed"));
      };

      run(transaction.objectStore(storeName), (value) => {
        result = value;
      });
    });
  } finally {
    database.close();
  }
}

export function readPhotos(signal: AbortSignal) {
  return transactPhotos<PhotoStorage>(signal, "readonly", (store, settle) => {
    const photos = store.get(collectionKey);
    const revision = store.get(revisionKey);
    revision.onsuccess = () => {
      const value: unknown = photos.result;
      settle({
        revision: isRevision(revision.result) ? revision.result : null,
        collection: value === undefined ? null : isCollection(value) ? value : "invalid",
      });
    };
  });
}

export function removePhotos(signal: AbortSignal) {
  return transactPhotos<void>(signal, "readwrite", (store) => {
    store.delete(collectionKey);
    store.put(newRevision(), revisionKey);
  });
}

/** Both replacement and removal advance the revision, including removal of an empty collection. */
export function replacePhotos(
  signal: AbortSignal,
  displayId: string,
  photos: readonly ArrayBuffer[],
  expectedRevision: string | null,
  allowed: () => boolean,
) {
  const collection: PrivatePhotoCollection = {
    displayId,
    selection: newRevision(),
    approvedVersion: null,
    photos,
  };

  return transactPhotos<boolean>(signal, "readwrite", (store, settle) => {
    const request = store.get(revisionKey);
    request.onsuccess = () => {
      const revision: unknown = request.result ?? null;

      if (revision !== expectedRevision || !allowed()) {
        settle(false);

        return;
      }

      store.put(collection, collectionKey);
      store.put(collection.selection, revisionKey);
      settle(true);
    };
  });
}

/** Check the saved approval while the store is locked for the synchronous draw. */
export function withPhotoApproval(
  signal: AbortSignal,
  expected: PrivatePhotoCollection,
  draw: () => void,
) {
  return transactPhotos<boolean>(signal, "readonly", (store, settle) => {
    const request = store.get(collectionKey);
    request.onsuccess = () => {
      const current: unknown = request.result;

      const approved =
        !signal.aborted &&
        isCollection(current) &&
        current.displayId === expected.displayId &&
        current.selection === expected.selection &&
        current.approvedVersion === expected.approvedVersion;

      if (approved) {
        try {
          draw();
        } catch {
          store.transaction.abort();

          return;
        }
      }

      settle(approved);
    };
  });
}

/** Prevent late approval or revocation from modifying a replacement collection. */
export function setPhotoApproval(
  signal: AbortSignal,
  expected: PrivatePhotoCollection,
  approvedVersion: number | null,
  allowed: () => boolean,
) {
  return transactPhotos<boolean>(signal, "readwrite", (store, settle) => {
    const request = store.get(collectionKey);
    request.onsuccess = () => {
      const current: unknown = request.result;

      if (
        !isCollection(current) ||
        current.displayId !== expected.displayId ||
        current.selection !== expected.selection ||
        current.approvedVersion !== expected.approvedVersion ||
        !allowed()
      ) {
        settle(false);

        return;
      }

      store.put({ ...current, approvedVersion }, collectionKey);
      settle(true);
    };
  });
}
