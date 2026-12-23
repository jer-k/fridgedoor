import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { PushCredentials } from "@fridgedoor/domain/web-push";
import { Array, Clock, Context, Effect, Layer, Redacted, Schema } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { SqlClient } from "effect/sql";
import { linksTable } from "../displays/pairing-migration.ts";
import { deliveriesTable } from "./migration.ts";

interface Proof {
  readonly id: string;
  readonly linkId: string;
  readonly token: Redacted.Redacted<string>;
}

interface Registration {
  readonly display_id: string;
  readonly link_id: string;
  readonly push_revision: string;
  readonly push_zone: string;
  readonly push_subscription: string;
}

const conflict = () => new Conflict({ id: "web-push" });

const decode = Schema.decodeEffect(Schema.fromJsonString(PushCredentials));

const make = Effect.gen(function* () {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  const links = sql(linksTable);
  const deliveries = sql(deliveriesTable);
  const digest = yield* Digest.Digest;

  const authorized = Effect.fnUntraced(function* ({ id, linkId, token }: Proof) {
    const hash = yield* digest.digestHex(
      Digest.sha256,
      new TextEncoder().encode(Redacted.value(token)),
    );

    return sql`display_id = ${id} AND link_id = ${linkId} AND token_hash = ${hash}`;
  });

  const status = Effect.fnUntraced(
    function* (request: Proof & { timeZone: string }, publicKey: string | null) {
      const condition = yield* authorized(request);

      const [row] = yield* sql<{
        push_revision: string | null;
        push_key: string | null;
        push_zone: string | null;
      }>`SELECT push_revision, push_key, push_zone FROM ${links} WHERE ${condition}`;

      if (!row) return yield* conflict();

      if (row.push_revision !== null && row.push_zone !== request.timeZone)
        yield* sql`UPDATE ${links} SET push_zone = ${request.timeZone} WHERE ${condition} AND push_revision = ${row.push_revision}`;

      return {
        publicKey,
        revision: row.push_revision,
        active: publicKey !== null && publicKey === row.push_key,
      };
    },
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  const subscribe = Effect.fnUntraced(
    function* (
      request: Proof & {
        revision: string | null;
        timeZone: string;
        publicKey: string;
        subscription: Redacted.Redacted<typeof PushCredentials.Type>;
      },
    ) {
      const condition = yield* authorized(request);
      const revision = SecureRandom.uuidV4Unsafe();

      const expected =
        request.revision === null
          ? sql`push_revision IS NULL`
          : sql`push_revision = ${request.revision}`;

      const subscription = JSON.stringify(Redacted.value(request.subscription));

      const [updated] =
        yield* sql`UPDATE ${links} SET push_revision = ${revision}, push_subscription = ${subscription},
      push_zone = ${request.timeZone}, push_key = ${request.publicKey}
      WHERE ${condition} AND ${expected} RETURNING link_id`;

      if (!updated) return yield* conflict();

      return { publicKey: request.publicKey, revision, active: true };
    },
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  const disable = Effect.fnUntraced(
    function* (linkId: string, revision: string, proof?: Proof) {
      const condition = proof ? yield* authorized(proof) : sql`link_id = ${linkId}`;

      const [updated] =
        yield* sql`UPDATE ${links} SET push_revision = NULL, push_key = NULL, push_zone = NULL, push_subscription = NULL
      WHERE ${condition} AND push_revision = ${revision} RETURNING link_id`;

      if (!updated && proof) return yield* conflict();
    },
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  const reserveTest = Effect.fnUntraced(
    function* (request: Proof & { revision: string }, key: string) {
      const condition = yield* authorized(request);
      const now = yield* Clock.currentTimeMillis;
      const expected = sql`${condition} AND push_revision = ${request.revision} AND push_key = ${key}`;

      const [row] = yield* sql<Registration>`UPDATE ${links} SET push_test_after = ${now + 60_000}
      WHERE ${expected} AND (push_test_after IS NULL OR push_test_after <= ${now})
      RETURNING push_subscription`;

      if (row) return yield* decode(row.push_subscription).pipe(Effect.mapError(conflict));
      const [current] = yield* sql`SELECT link_id FROM ${links} WHERE ${expected}`;

      if (!current) return yield* conflict();

      return null;
    },
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  const subscriptions = Effect.fnUntraced(
    function* (key: string) {
      const now = yield* Clock.currentTimeMillis;
      yield* sql`DELETE FROM ${deliveries} WHERE seen_at < ${now - 90 * 86_400_000}`;

      return yield* sql<Registration>`SELECT link_id, display_id, push_zone, push_revision, push_subscription FROM ${links} WHERE push_key = ${key}`;
    },
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  /** Claim before network I/O. A crash can defer a retry but two pollers cannot both claim it. */
  const claim = Effect.fnUntraced(
    function* (row: Registration, keys: readonly string[]) {
      const now = yield* Clock.currentTimeMillis;
      const lock = sql.onDialectOrElse({ pg: () => sql` FOR UPDATE`, orElse: () => sql`` });

      const [current] =
        yield* sql`SELECT link_id FROM ${links} WHERE link_id = ${row.link_id} AND push_revision = ${row.push_revision}${lock}`;

      if (!current) return [];
      const claimed: string[] = [];

      for (const batch of Array.chunksOf(keys, 100)) {
        const pending = new Set(batch);

        const existing = yield* sql<{ reminder: string }>`SELECT reminder FROM ${deliveries}
          WHERE link_id = ${row.link_id} AND reminder IN ${sql.in(batch)}
          AND (retry_after IS NULL OR retry_after > ${now} OR attempts >= 3)`;

        for (const item of existing) pending.delete(item.reminder);

        const values = [...pending].map((reminder) => ({
          link_id: row.link_id,
          reminder,
          attempts: 1,
          retry_after: now + 60_000,
          seen_at: now,
        }));

        if (!Array.isArrayNonEmpty(values)) continue;

        const entries = yield* sql<{
          reminder: string;
        }>`INSERT INTO ${deliveries} ${sql.insert(values)}
        ON CONFLICT (link_id, reminder) DO UPDATE SET attempts = ${deliveries}.attempts+1, retry_after = ${now + 60_000}
        WHERE ${deliveries}.retry_after <= ${now} AND ${deliveries}.attempts < 3 RETURNING reminder`;

        for (const entry of entries) claimed.push(entry.reminder);
      }

      return claimed;
    },
    sql.withTransaction,
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  const accepted = Effect.fnUntraced(
    function* (linkId: string, keys: readonly string[]) {
      for (const batch of Array.chunksOf(keys, 100))
        yield* sql`UPDATE ${deliveries} SET retry_after = NULL WHERE link_id = ${linkId} AND reminder IN ${sql.in(batch)}`;
    },
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  return { status, subscribe, disable, reserveTest, subscriptions, claim, accepted, decode };
});

export class PushStore extends Context.Service<PushStore, Effect.Success<typeof make>>()(
  "@fridgedoor/server/PushStore",
) {
  static readonly layer = Layer.effect(this, make).pipe(Layer.provide(Digest.layerWebCrypto));
}
