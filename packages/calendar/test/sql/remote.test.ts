import { PgClient } from "@effect/sql-pg";
import { SqliteClient } from "@effect/sql-sqlite-node";
import { assert, describe, layer } from "@effect/vitest";
import { Effect, Layer, Redacted } from "effect";
import { SecureRandom } from "effect/crypto";
import type { SqlClient, SqlError } from "effect/sql";
import { Override } from "../../src/model.ts";
import { CalendarStore, RemoteInstance, RemoteMaster } from "../../src/sql/index.ts";
import type { RemoteItem, SyncState } from "../../src/sql/index.ts";
import { calendar, event, utc } from "../../src/testing.ts";

const pgUrl = process.env["TEST_DATABASE_URL"];

const databases: ReadonlyArray<{
  dialect: string;
  client: Layer.Layer<SqlClient.SqlClient, SqlError.SqlError>;
}> = [
  { dialect: "sqlite", client: SqliteClient.layer({ filename: ":memory:" }) },
  ...(pgUrl === undefined
    ? []
    : [{ dialect: "pg", client: PgClient.layer({ url: Redacted.make(pgUrl) }) }]),
];

const state: SyncState = { cursor: "token", etag: null, lastSyncAt: null };

const master = (id: string, uid: string, title: string): RemoteItem => ({
  id,
  seriesId: id,
  etag: `"${id}"`,
  entry: RemoteMaster.make({
    event: event({
      uid,
      title,
      start: utc("2026-01-01T09:00:00Z"),
      rrule: { freq: "DAILY", count: 3 },
    }),
  }),
});

describe.each(databases)("remote mirror ($dialect)", ({ client }) => {
  layer(
    CalendarStore.layerMigrated({ tablePrefix: "remote_mirror_" }).pipe(Layer.provideMerge(client)),
  )((it) => {
    it.effect("rebuilds affected series, resolves UID collisions and skips invalid series", () =>
      Effect.gen(function* () {
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        yield* store.createCalendar(calendar({ id }));

        const apply = Effect.fn(function* (
          upserts: ReadonlyArray<RemoteItem>,
          removals: ReadonlyArray<string> = [],
          replace = false,
        ) {
          const current = yield* store.getCalendar(id);
          const previous = yield* store.getSyncState(id);

          return yield* store.applyRemoteChanges(
            id,
            current.version,
            previous?.version ?? null,
            state,
            { replace, upserts, removals },
          );
        });

        const first = yield* apply(
          [master("a", "dup", "First"), master("b", "dup", "Second")],
          [],
          true,
        );

        assert.isTrue(first.changed);

        assert.deepEqual(
          (yield* store.listEvents(id)).map(
            ({ value }) => `${value.event.uid} ${value.event.title}`,
          ),
          ["b Second", "dup First"],
        );

        const before = yield* store.getCalendar(id);
        const noop = yield* apply([]);
        assert.isFalse(noop.changed);
        assert.deepEqual(yield* store.getCalendar(id), before);

        const moved: RemoteItem = {
          id: "a_2",
          seriesId: "a",
          etag: '"a_2"',
          entry: RemoteInstance.make({
            override: Override.make({
              recurrenceId: utc("2026-01-02T09:00:00Z"),
              cancelled: false,
              patch: { title: "Moved", start: utc("2026-01-02T12:00:00Z") },
            }),
          }),
        };

        const second = yield* apply([moved, master("b", "b", "Ignored")], ["b"]);
        assert.isTrue(second.changed);

        const [series] = yield* store.listEvents(id);
        assert.equal(series?.value.event.uid, "dup");
        assert.lengthOf(series?.value.overrides ?? [], 1);
        assert.lengthOf(yield* store.listEvents(id), 1);

        assert.deepEqual(
          (yield* store.listRemoteItems(id)).map(({ id, uid, recurrenceKey }) => [
            id,
            uid,
            recurrenceKey,
          ]),
          [
            ["a", "dup", null],
            ["a_2", "dup", "instant:2026-01-02T09:00:00Z"],
          ],
        );

        const invalid: RemoteItem = {
          id: "c",
          seriesId: "c",
          etag: null,
          entry: RemoteMaster.make({
            event: { ...event({ uid: "broken" }), end: utc("2025-01-01T00:00:00Z") },
          }),
        };

        const third = yield* apply([invalid]);
        assert.deepEqual(third.skipped, ["c"]);
        assert.isFalse(third.changed);
        assert.lengthOf(yield* store.listEvents(id), 1);
        assert.isNull((yield* store.listRemoteItems(id)).find(({ id }) => id === "c")?.uid ?? null);

        const original = yield* store.getEvent(id, "dup");
        const replacement = master("a", "dup", "First");
        assert.isFalse((yield* apply([replacement, moved], [], true)).changed);
        assert.deepEqual(yield* store.getEvent(id, "dup"), original);

        assert.isTrue((yield* apply([replacement], [], true)).changed);
        assert.deepEqual((yield* store.getEvent(id, "dup")).value.overrides, []);
        assert.deepEqual(
          (yield* store.listRemoteItems(id)).map(({ id }) => id),
          ["a"],
        );

        const current = yield* store.getCalendar(id);
        yield* store.deleteCalendar(id, current.version);
      }),
    );
  });
});
