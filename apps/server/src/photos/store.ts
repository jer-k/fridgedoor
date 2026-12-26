import { AdminForbidden } from "@fridgedoor/domain/admin";
import { pairingAlphabet } from "@fridgedoor/domain/display-pairing";
import {
  PhotoRejected,
  type PhotoChange,
  type PhotoLibrary,
  type PhotoUpload,
} from "@fridgedoor/domain/photos";
import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Clock, Context, Effect, Layer, Redacted } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { SqlClient, type SqlError } from "effect/sql";
import { linksTable } from "../displays/pairing-migration.ts";
import { PhotoProcessor } from "./access.ts";
import { albumsTable, entriesTable, grantsTable, libraryTable, photosTable } from "./migration.ts";

type Secret = Redacted.Redacted<string>;

interface Pair {
  readonly id: string;
  readonly linkId: string;
  readonly token: Secret;
}

interface Grant extends Pair {
  readonly grantId: string;
  readonly key: Secret;
}

const conflict = () => new Conflict({ id: "photo-library" });

const unavailable = () => Effect.fail(new DatabaseUnavailable());

const lifetime = 10 * 60_000;

const maxAttempts = 8;

const capacity = () => new PhotoRejected({ reason: "capacity" });

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const digest = yield* Digest.Digest;
  const processor = yield* PhotoProcessor;
  const library = sql(libraryTable);
  const photos = sql(photosTable);
  const albums = sql(albumsTable);
  const entries = sql(entriesTable);
  const grants = sql(grantsTable);
  const links = sql(linksTable);

  const hash = (text: string) => digest.digestHex(Digest.sha256, new TextEncoder().encode(text));

  const list = Effect.gen(function* (): Effect.fn.Return<
    PhotoLibrary,
    SqlError.SqlError | Conflict
  > {
    const [start] = yield* sql<{ revision: number }>`SELECT revision FROM ${library}`;
    const items = yield* sql<{ id: string }>`SELECT id FROM ${photos} ORDER BY position`;

    const groups = yield* sql<{
      id: string;
      name: string;
      shuffle: number;
    }>`SELECT id,name,shuffle FROM ${albums} ORDER BY name,id`;

    const members = yield* sql<{
      album_id: string;
      photo_id: string;
    }>`SELECT album_id,photo_id FROM ${entries} ORDER BY position`;

    const assigned = yield* sql<{
      album_id: string;
      link_id: string;
      grant_id: string;
      accepted: number;
      attempts: number;
      expires_at: string | number;
    }>`
      SELECT album_id,link_id,grant_id,accepted,attempts,expires_at FROM ${grants}`;

    const [end] = yield* sql<{ revision: number }>`SELECT revision FROM ${library}`;

    if (!start || start.revision !== end?.revision) return yield* conflict();
    const now = yield* Clock.currentTimeMillis;

    return {
      revision: start.revision,
      photos: items.map((item) => item.id),
      albums: groups.map(({ id, name, shuffle }) => ({
        id,
        name,
        shuffle: shuffle === 1,
        photos: members.filter((row) => row.album_id === id).map((row) => row.photo_id),
      })),
      grants: assigned.map((row) => ({
        grantId: row.grant_id,
        linkId: row.link_id,
        albumId: row.album_id,
        state: row.accepted
          ? "accepted"
          : Number(row.expires_at) <= now || row.attempts >= maxAttempts
            ? "expired"
            : "pending",
      })),
    };
  }).pipe(Effect.catchTag("SqlError", unavailable));

  const advance = Effect.fnUntraced(function* (revision: number) {
    const [next] = yield* sql<{
      revision: number;
    }>`UPDATE ${library} SET revision=revision+1 WHERE revision=${revision} RETURNING revision`;

    if (!next) return yield* conflict();

    return next.revision;
  });

  const attach = Effect.fnUntraced(function* (albumId: string, photoId: string, revision: number) {
    const [added] = yield* sql`INSERT INTO ${entries} (album_id,photo_id,position)
     SELECT a.id,p.id,${revision} FROM ${albums} a, ${photos} p
     WHERE a.id=${albumId} AND p.id=${photoId}
     ON CONFLICT DO NOTHING RETURNING photo_id`;

    if (!added) return yield* conflict();
    yield* sql`UPDATE ${albums} SET revision=${revision} WHERE id=${albumId}`;
  });

  const upload = Effect.fnUntraced(
    function* (input: typeof PhotoUpload.Type) {
      if (!processor) return yield* new AdminForbidden();
      const { slide, thumbnail } = yield* processor(input.jpeg);

      return yield* sql.withTransaction(
        Effect.gen(function* () {
          const revision = yield* advance(input.revision);
          const photoId = SecureRandom.uuidV4Unsafe();

          const [inserted] = yield* sql`INSERT INTO ${photos} (id,position,slide,thumbnail)
       SELECT ${photoId},${revision},${slide},${thumbnail}
       WHERE (SELECT COUNT(*) FROM ${photos}) < 200 RETURNING id`;

          if (!inserted) return yield* capacity();
          yield* attach(input.albumId, photoId, revision);

          return { revision };
        }),
      );
    },
    Effect.catchTag("SqlError", unavailable),
  );

  const thumbnail = Effect.fnUntraced(
    function* (photoId: string) {
      const [row] = yield* sql<{
        thumbnail: string;
      }>`SELECT thumbnail FROM ${photos} WHERE id=${photoId}`;

      if (!row) return yield* conflict();

      return { jpeg: Redacted.make(row.thumbnail) };
    },
    Effect.catchTag("SqlError", unavailable),
  );

  const change = Effect.fnUntraced(
    function* (previous: number, input: PhotoChange) {
      const revision = yield* advance(previous);
      let code: Secret | null = null;

      switch (input.action) {
        case "create": {
          const [row] = yield* sql`INSERT INTO ${albums} (id,name,revision)
        SELECT ${SecureRandom.uuidV4Unsafe()},${input.name},${revision}
        WHERE (SELECT COUNT(*) FROM ${albums}) < 32 RETURNING id`;

          if (!row) return yield* capacity();
          break;
        }

        case "edit": {
          const [row] =
            yield* sql`UPDATE ${albums} SET name=${input.name},shuffle=${input.shuffle ? 1 : 0},revision=${revision}
       WHERE id=${input.albumId} RETURNING id`;

          if (!row) return yield* conflict();
          break;
        }

        case "deleteAlbum": {
          const [row] = yield* sql`DELETE FROM ${albums} WHERE id=${input.albumId} RETURNING id`;

          if (!row) return yield* conflict();
          break;
        }

        case "deletePhoto": {
          yield* sql`UPDATE ${albums} SET revision=${revision}
          WHERE id IN (SELECT album_id FROM ${entries} WHERE photo_id=${input.photoId})`;
          const [row] = yield* sql`DELETE FROM ${photos} WHERE id=${input.photoId} RETURNING id`;

          if (!row) return yield* conflict();
          break;
        }

        case "remove": {
          const [row] =
            yield* sql`DELETE FROM ${entries} WHERE photo_id=${input.photoId} AND album_id=${input.albumId} RETURNING photo_id`;

          if (!row) return yield* conflict();
          yield* sql`UPDATE ${albums} SET revision=${revision} WHERE id=${input.albumId}`;
          break;
        }

        case "add":
          yield* attach(input.albumId, input.photoId, revision);
          break;
        case "assign": {
          const raw = Array.from(
            SecureRandom.randomBytesUnsafe(8),
            (byte) => pairingAlphabet[byte & 31],
          ).join("");

          const codeHash = yield* hash(raw);
          const expires = (yield* Clock.currentTimeMillis) + lifetime;

          const [row] = yield* sql<{ needs_code: number }>`
          INSERT INTO ${grants} (grant_id,link_id,album_id,code_hash,expires_at)
          SELECT ${SecureRandom.uuidV4Unsafe()}, l.link_id,a.id,${codeHash},${expires} FROM ${links} l, ${albums} a
          WHERE l.link_id=${input.linkId} AND a.id=${input.albumId}
          ON CONFLICT (link_id) DO UPDATE SET
            grant_id=excluded.grant_id,album_id=excluded.album_id,accepted=0,attempts=0,
            code_hash=CASE WHEN ${grants}.key_hash IS NULL THEN excluded.code_hash ELSE NULL END,
            expires_at=excluded.expires_at
          RETURNING CASE WHEN key_hash IS NULL THEN 1 ELSE 0 END AS needs_code`;

          if (!row) return yield* conflict();

          if (row.needs_code) code = Redacted.make(raw);
          break;
        }

        case "revoke": {
          const [row] =
            yield* sql`DELETE FROM ${grants} WHERE grant_id=${input.grantId} RETURNING grant_id`;

          if (!row) return yield* conflict();
          break;
        }
      }

      return { revision, code };
    },
    sql.withTransaction,
    Effect.catchTag("SqlError", unavailable),
  );

  const linked = Effect.fnUntraced(function* (input: Pair) {
    const tokenHash = yield* hash(Redacted.value(input.token));

    return sql`link_id IN (SELECT link_id FROM ${links} WHERE display_id=${input.id} AND link_id=${input.linkId} AND token_hash=${tokenHash})`;
  });

  const offer = Effect.fnUntraced(
    function* (input: Pair & { readonly key: Secret | null }) {
      const where = yield* linked(input);
      const keyHash = input.key ? yield* hash(Redacted.value(input.key)) : "";
      const now = yield* Clock.currentTimeMillis;

      const [row] = yield* sql<{ grant_id: string; key_hash: string | null; name: string }>`
     SELECT grant_id,key_hash,name FROM ${grants} JOIN ${albums} ON album_id=id
     WHERE ${where} AND accepted=0 AND attempts < ${maxAttempts} AND expires_at > ${now}
       AND expires_at <= ${now + lifetime} AND (key_hash IS NULL OR key_hash=${keyHash})`;

      return row
        ? {
            grantId: row.grant_id,
            requiresCode: row.key_hash === null,
            name: row.key_hash === null ? null : row.name,
          }
        : null;
    },
    Effect.catchTag("SqlError", unavailable),
  );

  /** Count a bad code even on denial. Serialize against reassignment and check expiry after admission. */
  const accept = Effect.fnUntraced(
    function* (input: Grant & { readonly code: Secret | null }) {
      const where = yield* linked(input);
      const keyHash = yield* hash(Redacted.value(input.key));

      const codeHash = input.code
        ? yield* hash(Redacted.value(input.code).replace(/\s/gu, "").toUpperCase())
        : "";

      if (Redacted.value(input.key) === Redacted.value(input.token))
        return yield* new AdminForbidden();

      const accepted = yield* sql.withTransaction(
        Effect.gen(function* () {
          const [row] = yield* sql<{
            expires_at: number | string;
            code_hash: string | null;
            key_hash: string | null;
          }>`
       UPDATE ${grants} SET attempts=attempts+1 WHERE ${where} AND grant_id=${input.grantId}
       AND accepted=0 AND attempts < ${maxAttempts} RETURNING expires_at,code_hash,key_hash`;

          const now = yield* Clock.currentTimeMillis;

          if (!row || Number(row.expires_at) <= now || Number(row.expires_at) > now + lifetime)
            return false;

          if (row.key_hash !== null ? row.key_hash !== keyHash : row.code_hash !== codeHash)
            return false;
          yield* sql`UPDATE ${grants} SET accepted=1,key_hash=${keyHash},code_hash=NULL WHERE grant_id=${input.grantId}`;

          return true;
        }),
      );

      if (!accepted) return yield* new AdminForbidden();

      return { grantId: input.grantId };
    },
    Effect.catchTag("SqlError", unavailable),
  );

  const entitled = Effect.fnUntraced(function* (input: Grant) {
    const where = yield* linked(input);
    const keyHash = yield* hash(Redacted.value(input.key));

    return sql`${where} AND grant_id=${input.grantId} AND key_hash=${keyHash} AND accepted=1`;
  });

  const album = Effect.fnUntraced(
    function* (input: Grant) {
      const where = yield* entitled(input);

      const rows = yield* sql<{
        name: string;
        revision: number;
        shuffle: number;
        photo_id: string | null;
      }>`
    SELECT a.name,a.revision,a.shuffle,e.photo_id FROM ${grants} g JOIN ${albums} a ON a.id=g.album_id
    LEFT JOIN ${entries} e ON e.album_id=a.id WHERE ${where} ORDER BY e.position`;

      const first = rows[0];

      if (!first) return yield* new AdminForbidden();

      return {
        grantId: input.grantId,
        revision: first.revision,
        name: first.name,
        shuffle: first.shuffle === 1,
        photos: rows.flatMap((row) => (row.photo_id === null ? [] : [row.photo_id])),
      };
    },
    Effect.catchTag("SqlError", unavailable),
  );

  const slide = Effect.fnUntraced(
    function* (input: Grant & { readonly photoId: string; readonly revision: number }) {
      const where = yield* entitled(input);

      const [row] = yield* sql<{ slide: string }>`
     SELECT p.slide FROM ${grants} g JOIN ${albums} a ON a.id=g.album_id
     JOIN ${entries} e ON e.album_id=a.id JOIN ${photos} p ON p.id=e.photo_id
     WHERE ${where} AND a.revision=${input.revision} AND p.id=${input.photoId}`;

      if (!row) return yield* new AdminForbidden();

      return { jpeg: Redacted.make(row.slide) };
    },
    Effect.catchTag("SqlError", unavailable),
  );

  const stop = Effect.fnUntraced(
    function* (input: Grant) {
      const where = yield* entitled(input);
      yield* sql`DELETE FROM ${grants} WHERE ${where}`;
    },
    Effect.catchTag("SqlError", unavailable),
  );

  return { list, change, upload, thumbnail, offer, accept, album, slide, stop };
});

export class PhotoLibraryStore extends Context.Service<
  PhotoLibraryStore,
  Effect.Success<typeof make>
>()("@fridgedoor/server/PhotoLibraryStore") {
  static readonly layer = Layer.effect(this, make).pipe(Layer.provide(Digest.layerWebCrypto));
}
