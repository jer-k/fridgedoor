import {
  PairingLimited,
  pairingAlphabet,
  type NamedDisplay,
  type PairingStatus,
} from "@fridgedoor/domain/display-pairing";
import type { DisplayWrite } from "@fridgedoor/domain/displays";
import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Clock, Context, Effect, Layer, Redacted } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { SqlClient, type SqlError } from "effect/sql";
import { attemptsTable, linksTable } from "./pairing-migration.ts";
import { DisplayStore } from "./store.ts";

interface Proof {
  readonly id: string;
  readonly token: Redacted.Redacted<string>;
}

interface LinkedRow {
  readonly display_id: string;
  readonly name: string;
  readonly link_id: string;
  readonly revision: number;
  readonly last_seen: number | string;
}

type Link = Pick<NamedDisplay, "linkId" | "revision">;

const conflict = () => new Conflict({ id: "display-pairing" });

const requireMatch = <A>(value: A | null) =>
  value === null ? Effect.fail(conflict()) : Effect.succeed(value);

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const displays = yield* DisplayStore;
  const digest = yield* Digest.Digest;
  const links = sql(linksTable);
  const attempts = sql(attemptsTable);

  const hash = (secret: string) =>
    digest.digestHex(Digest.sha256, new TextEncoder().encode(secret));

  /** The transaction commits an unsuccessful guess too. Convert a miss to Conflict only after commit. */
  const reserve = Effect.fnUntraced(function* (action: "start" | "approve") {
    const now = yield* Clock.currentTimeMillis;
    const cutoff = now - 60_000;
    const future = now + 60_000;

    const [reserved] = yield* sql`
      UPDATE ${attempts}
      SET started = CASE WHEN started <= ${cutoff} OR started > ${future} THEN ${now} ELSE started END,
          attempts = CASE WHEN started <= ${cutoff} OR started > ${future} THEN 1 ELSE attempts + 1 END
      WHERE action = ${action}
        AND (started <= ${cutoff} OR started > ${future} OR attempts < ${action === "start" ? 16 : 10})
      RETURNING action`;

    if (!reserved) return yield* new PairingLimited();

    return yield* Clock.currentTimeMillis;
  });

  const start = Effect.fnUntraced(
    function* ({ id, token, rotate }: Proof & { readonly rotate: boolean }) {
      const code = Array.from(
        SecureRandom.randomBytesUnsafe(8),
        (byte) => pairingAlphabet[byte & 31],
      ).join("");

      const codeHash = yield* hash(code);
      const tokenHash = yield* hash(Redacted.value(token));
      const now = yield* reserve("start");
      const expiresAt = now + 300_000;

      yield* sql`DELETE FROM ${links} WHERE expires_at <= ${now}`;

      const [capacity] = yield* sql<{ count: number | string }>`
        SELECT COUNT(*) AS count FROM ${links} WHERE link_id IS NULL AND display_id <> ${id}`;

      if (capacity === undefined || Number(capacity.count) >= 32) return new PairingLimited();

      const [issued] = rotate
        ? yield* sql`
            UPDATE ${links} SET code_hash = ${codeHash}, expires_at = ${expiresAt}, last_seen = ${now}
            WHERE display_id = ${id} AND link_id IS NULL AND token_hash = ${tokenHash}
            RETURNING display_id`
        : yield* sql`
            INSERT INTO ${links} (display_id, token_hash, code_hash, expires_at, last_seen)
            VALUES (${id}, ${tokenHash}, ${codeHash}, ${expiresAt}, ${now})
            ON CONFLICT (display_id) DO NOTHING RETURNING display_id`;

      return issued ? { code: Redacted.make(code), expiresAt, remainingMs: expiresAt - now } : null;
    },
    sql.withTransaction,
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
    Effect.flatMap((result) =>
      result instanceof PairingLimited ? Effect.fail(result) : Effect.succeed(result),
    ),
    Effect.flatMap(requireMatch),
  );

  const status = Effect.fnUntraced(
    function* ({ id, token }: Proof): Effect.fn.Return<PairingStatus, SqlError.SqlError> {
      const tokenHash = yield* hash(Redacted.value(token));
      const now = yield* Clock.currentTimeMillis;

      const [row] = yield* sql<{
        link_id: string | null;
        name: string | null;
        expires_at: number | string | null;
        last_seen: number | string;
      }>`SELECT link_id, name, expires_at, last_seen FROM ${links}
          WHERE display_id = ${id} AND token_hash = ${tokenHash}`;

      if (!row) return { state: "unlinked" };

      if (row.link_id === null || row.name === null)
        return Number(row.expires_at) > now
          ? {
              state: "pending",
              expiresAt: Number(row.expires_at),
              remainingMs: Number(row.expires_at) - now,
            }
          : { state: "unlinked" };

      if (Number(row.last_seen) <= now - 60_000)
        yield* sql`UPDATE ${links} SET last_seen = ${now}
          WHERE link_id = ${row.link_id} AND last_seen <= ${now - 60_000}`;

      return { state: "linked", linkId: row.link_id, name: row.name };
    },
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  const named = (row: LinkedRow, preferences: NamedDisplay["preferences"]): NamedDisplay => ({
    linkId: row.link_id,
    revision: row.revision,
    name: row.name,
    lastSeen: Number(row.last_seen),
    preferences,
  });

  const read = (row: LinkedRow) =>
    Effect.map(displays.get(row.display_id), (preferences) => named(row, preferences));

  const list = Effect.gen(function* () {
    const rows = yield* sql<LinkedRow>`
      SELECT display_id, link_id, name, revision, last_seen FROM ${links}
      WHERE link_id IS NOT NULL ORDER BY name, display_id`;

    return yield* Effect.forEach(rows, read);
  }).pipe(Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())));

  const approve = Effect.fnUntraced(
    function* ({ code, name }: { code: Redacted.Redacted<string>; name: string }) {
      const compact = Redacted.value(code).replace(/[\s-]/gu, "").toUpperCase();
      const codeHash = yield* hash(compact);
      yield* reserve("approve");

      const lock = sql.onDialectOrElse({
        pg: () => sql` FOR UPDATE`,
        orElse: () => sql``,
      });

      const [pending] = yield* sql<{ display_id: string }>`
        SELECT display_id FROM ${links} WHERE code_hash = ${codeHash}${lock}`;

      if (pending === undefined) return null;

      const now = yield* Clock.currentTimeMillis;

      const [row] = yield* sql<LinkedRow>`
        UPDATE ${links} SET name = ${name}, link_id = ${SecureRandom.uuidV4Unsafe()},
          code_hash = NULL, expires_at = NULL, revision = 1
        WHERE display_id = ${pending.display_id} AND expires_at > ${now} AND link_id IS NULL
        RETURNING display_id, link_id, name, revision, last_seen`;

      return row === undefined ? null : yield* read(row);
    },
    sql.withTransaction,
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
    Effect.flatMap(requireMatch),
  );

  const update = Effect.fnUntraced(
    function* ({
      linkId,
      revision,
      name,
      preferences,
    }: Link & { name: string; preferences: typeof DisplayWrite.Type }) {
      const [row] = yield* sql<LinkedRow>`
        UPDATE ${links} SET revision = revision + 1, name = ${name}
        WHERE link_id = ${linkId} AND revision = ${revision} AND revision < 2147483647
        RETURNING display_id, link_id, name, revision, last_seen`;

      if (!row) return yield* conflict();

      return named(row, yield* displays.updateReviewed(row.display_id, preferences));
    },
    sql.withTransaction,
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  const unlink = Effect.fnUntraced(
    function* ({ linkId, revision }: Link) {
      const [row] = yield* sql`DELETE FROM ${links}
        WHERE link_id = ${linkId} AND revision = ${revision} RETURNING display_id`;

      if (!row) return yield* conflict();
    },
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  const disconnect = Effect.fnUntraced(
    function* ({ id, token, linkId }: Proof & { linkId: string }) {
      const tokenHash = yield* hash(Redacted.value(token));

      const [row] = yield* sql`DELETE FROM ${links}
        WHERE display_id = ${id} AND token_hash = ${tokenHash} AND link_id = ${linkId}
        RETURNING display_id`;

      if (!row) return yield* conflict();
    },
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  return { start, status, disconnect, list, approve, update, unlink };
});

export class DisplayPairingStore extends Context.Service<
  DisplayPairingStore,
  Effect.Success<typeof make>
>()("@fridgedoor/server/DisplayPairingStore") {
  static readonly layer = Layer.effect(this, make).pipe(Layer.provide(Digest.layerWebCrypto));
}
