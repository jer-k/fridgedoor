import { Context, Effect, Layer, Redacted, Schema } from "effect";
import { Hex } from "effect/encoding";
import { readDisplayId } from "./display-preferences.ts";

const StoredProof = Schema.Struct({
  token: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/u)),
  generation: Schema.String,
  startingUntil: Schema.Natural,
  unconfirmedUntil: Schema.Natural,
});

const isStored = Schema.is(StoredProof);

export interface PairingProof {
  readonly token: Redacted.Redacted<string>;
  readonly generation: string;
  readonly startingUntil: number;
  readonly unconfirmedUntil: number;
}

type Edit = (current: PairingProof | null) => PairingProof | null;

/** IndexedDB serializes read-modify-write across tabs without broadcasting proof in storage events. */
function transact(signal: AbortSignal, id: string, edit: Edit) {
  return new Promise<PairingProof | null>((resolve, reject) => {
    const request = indexedDB.open("fridgedoor-display-pairing", 1);
    let failed = false;

    const fail = () => {
      failed = true;
      reject(new Error("Pairing storage unavailable"));
    };

    request.onupgradeneeded = () => request.result.createObjectStore("proofs");
    request.onerror = fail;
    request.onblocked = fail;
    request.onsuccess = () => {
      const db = request.result;

      try {
        if (failed || signal.aborted) return fail();

        const transaction = db.transaction("proofs", "readwrite");
        const store = transaction.objectStore("proofs");
        const read = store.get(id);
        let next: PairingProof | null;

        transaction.onabort = fail;
        transaction.oncomplete = () => {
          if (readDisplayId() !== id) fail();
          else resolve(next);
        };

        read.onsuccess = () => {
          const stored: unknown = read.result;

          if (
            signal.aborted ||
            readDisplayId() !== id ||
            (stored !== undefined && !isStored(stored))
          ) {
            transaction.abort();

            return;
          }

          const current =
            stored === undefined ? null : { ...stored, token: Redacted.make(stored.token) };

          try {
            next = edit(current);

            if (next === current) return;

            if (next === null) store.delete(id);
            else store.put({ ...next, token: Redacted.value(next.token) }, id);
          } catch {
            transaction.abort();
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

export class PairingProofStore extends Context.Service<
  PairingProofStore,
  {
    readonly change: (id: string, edit: Edit) => Effect.Effect<PairingProof | null, "storage">;
  }
>()("display/PairingProofStore") {
  static readonly layer = Layer.succeed(this, {
    change: (id, edit) =>
      Effect.tryPromise((signal) => transact(signal, id, edit)).pipe(
        Effect.timeout("5 seconds"),
        Effect.mapError(() => "storage" as const),
      ),
  });
}

/** Covers the start, status, and fallback start timeouts and the IndexedDB transactions between them. */
export const pairingStartLeaseMs = 40_000;

/** Each explicit start claims a new generation even when rotating the same token. */
export function beginPairing(current: PairingProof | null, now: number): PairingProof {
  return {
    token: current?.token ?? Redacted.make(Hex.encode(crypto.getRandomValues(new Uint8Array(32)))),
    generation: Hex.encode(crypto.getRandomValues(new Uint8Array(16))),
    startingUntil: now + pairingStartLeaseMs,
    unconfirmedUntil: now + 300_000,
  };
}
