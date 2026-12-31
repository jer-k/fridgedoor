import { DisplayId } from "@fridgedoor/domain/displays";
import { WallAlbum } from "@fridgedoor/domain/photos";
import { Schema } from "effect";
import { Hex } from "effect/encoding";

export const offlineLifetime = 15 * 60_000;

export const offlineLimit = 32;

export const freshKey = () => Hex.encode(crypto.getRandomValues(new Uint8Array(32)));

const Trust = Schema.Struct({
  id: DisplayId,
  linkId: DisplayId,
  generation: Schema.String,
  key: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/u)),
  epoch: Schema.String,
  grantId: Schema.NullOr(DisplayId),
  version: Schema.Natural,
  offline: Schema.Boolean,
  pendingUntil: Schema.Natural,
  checked: Schema.Natural,
  manifest: Schema.NullOr(WallAlbum),
});

export type Trust = typeof Trust.Type;

const valid = Schema.is(Trust);

const changes = new EventTarget();

const channelName = "fridgedoor-household-photo-change";

function openChannel() {
  try {
    return new BroadcastChannel(channelName);
  } catch {
    return null;
  }
}

export function observeCache(signal: AbortSignal, listener: () => void) {
  changes.addEventListener("changed", listener, { signal });
  const channel = openChannel();
  channel?.addEventListener("message", listener, { signal });
  signal.addEventListener("abort", () => channel?.close(), { once: true });
}

function notify() {
  changes.dispatchEvent(new Event("changed"));
  const channel = openChannel();
  channel?.postMessage(null);
  channel?.close();
}

export function fresh(record: Trust, now = Date.now()) {
  return (
    record.manifest !== null &&
    record.grantId === record.manifest.grantId &&
    now >= record.checked &&
    now - record.checked < (record.offline ? offlineLifetime : 15_000)
  );
}

/** One approval per browser. Serialize revocation, manifest replacements and individual cache writes across tabs. */
function transaction<A>(
  signal: AbortSignal,
  operation: (current: Trust | null, metadata: IDBObjectStore, slides: IDBObjectStore) => () => A,
) {
  return new Promise<A>((resolve, reject) => {
    const request = indexedDB.open("fridgedoor-household-album", 1);
    let stopped = false;

    const fail = () => {
      stopped = true;
      reject(new Error("Album storage unavailable"));
    };

    request.onerror = fail;
    request.onblocked = fail;
    request.onupgradeneeded = () => {
      request.result.createObjectStore("trust");
      request.result.createObjectStore("slides");
    };

    request.onsuccess = () => {
      const db = request.result;

      try {
        if (stopped || signal.aborted) return fail();
        const tx = db.transaction(["trust", "slides"], "readwrite");
        const metadata = tx.objectStore("trust");
        const slides = tx.objectStore("slides");
        const read = metadata.get("wall");
        let result: (() => A) | undefined;
        tx.onabort = fail;
        tx.oncomplete = () => {
          if (!result || signal.aborted) return fail();
          resolve(result());
        };

        read.onsuccess = () => {
          try {
            const value: unknown = read.result;

            if (signal.aborted) {
              tx.abort();

              return;
            }

            if (value !== undefined && !valid(value)) {
              metadata.clear();
              slides.clear();
            }

            result = operation(valid(value) ? value : null, metadata, slides);
          } catch {
            tx.abort();
          }
        };
      } catch {
        fail();
      } finally {
        db.close();
      }
    };
  });
}

export const trust = (signal: AbortSignal) => transaction(signal, (current) => () => current);

/** A confirmed shutdown retires the approval even if a network refresh is stuck.
 * Keep the separate wall key until the browser forgets it or the pairing ends. */
export async function disableAlbum(signal: AbortSignal) {
  const changed = await transaction(signal, (current, metadata, slides) => {
    if (!current?.grantId) return () => false;
    slides.clear();
    metadata.put(withoutAlbum(current), "wall");

    return () => true;
  });

  if (changed) notify();
}

export const withoutAlbum = (record: Trust): Trust => ({
  ...record,
  epoch: freshKey(),
  manifest: null,
  grantId: null,
  checked: 0,
  offline: false,
  pendingUntil: 0,
});

/** Change the epoch on every ownership or membership change. Old downloads can never refill a cleared cache. */
export async function replaceTrust(
  signal: AbortSignal,
  observed: Trust | null,
  next: Trust | null,
) {
  const result = await transaction(signal, (current, metadata, slides) => {
    if (current?.epoch !== observed?.epoch) throw new Error("Approval changed");

    if (current && next?.manifest && next.checked < current.checked)
      throw new Error("Older response");

    if (!next || next.epoch !== current?.epoch) slides.clear();

    if (next) metadata.put(next, "wall");
    else metadata.clear();

    return () => next;
  });

  if (result?.epoch !== observed?.epoch) notify();

  return result;
}

export function cachedSlide(signal: AbortSignal, record: Trust, id: string, bytes?: ArrayBuffer) {
  return transaction(signal, (current, _, slides) => {
    if (
      !current ||
      record.epoch !== current.epoch ||
      !fresh(current) ||
      !current.offline ||
      !current.manifest?.photos.slice(0, offlineLimit).includes(id)
    )
      return () => null;

    if (bytes) slides.put(bytes, id);
    const req = slides.get(id);

    return () => {
      const data: unknown = req.result;

      return data instanceof ArrayBuffer && data.byteLength <= 512 * 1024 ? data : null;
    };
  });
}
