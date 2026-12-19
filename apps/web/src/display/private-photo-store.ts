import { DisplayId, DisplayVersion } from "@fridgedoor/domain/displays";
import { Schema } from "effect";
import { photoLimit, storedBytes } from "./private-photo-images.ts";

const databaseName = "fridgedoor-private-photos";

const storeName = "screensaver";

const collectionKey = "photos";

const PrivatePhotoCollection = Schema.Struct({
  displayId: DisplayId,
  selection: Schema.String,
  approvedVersion: Schema.NullOr(DisplayVersion),
  photos: Schema.Array(
    Schema.instanceOf(Blob).check(
      Schema.makeFilter(
        (photo) => photo.type === "image/jpeg" && photo.size > 0 && photo.size <= storedBytes,
      ),
    ),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(photoLimit)),
});

export type PrivatePhotoCollection = typeof PrivatePhotoCollection.Type;

const isCollection = Schema.is(PrivatePhotoCollection);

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
  return transactPhotos<PrivatePhotoCollection | "invalid" | null>(
    signal,
    "readonly",
    (store, settle) => {
      const request = store.get(collectionKey);
      request.onsuccess = () => {
        const value: unknown = request.result;
        settle(value === undefined ? null : isCollection(value) ? value : "invalid");
      };
    },
  );
}

export function removePhotos(signal: AbortSignal) {
  return transactPhotos<void>(signal, "readwrite", (store) => {
    store.delete(collectionKey);
  });
}

/** Replacement always removes approval. The selection token stays inside browser storage code. */
export function replacePhotos(
  signal: AbortSignal,
  displayId: string,
  photos: readonly Blob[],
  allowed: () => boolean,
) {
  const collection: PrivatePhotoCollection = {
    displayId,
    selection: crypto.getRandomValues(new Uint32Array(4)).join("-"),
    approvedVersion: null,
    photos,
  };

  return transactPhotos<void>(signal, "readwrite", (store) => {
    if (!allowed()) {
      store.transaction.abort();

      return;
    }

    store.put(collection, collectionKey);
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
