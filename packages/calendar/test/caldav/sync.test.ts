import { PgClient } from "@effect/sql-pg";
import { SqliteClient } from "@effect/sql-sqlite-node";
import { assert, describe, layer } from "@effect/vitest";
import { Effect, Layer, Queue, Redacted, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import type { SqlClient, SqlError } from "effect/sql";
import { CalDavCredentials, syncCalDavCalendar } from "../../src/caldav.ts";
import { CalendarStore } from "../../src/sql/index.ts";
import { calendar } from "../../src/testing.ts";
import { ics, makeFakeCalDav, password, username } from "./fake-caldav.ts";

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

const setup = Effect.fn(function* (
  fake: ReturnType<typeof makeFakeCalDav>,
  supportsSyncCollection: boolean,
) {
  const store = yield* CalendarStore;
  const id = SecureRandom.uuidV4Unsafe();
  yield* store.createCalendar(calendar({ id }));

  const sync = syncCalDavCalendar(id, fake.collection, {
    baseUrl: fake.base,
    supportsSyncCollection,
  }).pipe(
    Effect.provide([fake.layer, CalDavCredentials.layerBasic(username, Redacted.make(password))]),
  );

  return { store, id, sync };
});

const override = [
  "BEGIN:VEVENT",
  "UID:series",
  "RECURRENCE-ID:20260305T090000Z",
  "DTSTAMP:20260301T090000Z",
  "DTSTART:20260305T100000Z",
  "DTEND:20260305T103000Z",
  "SUMMARY:Moved",
  "END:VEVENT",
].join("\r\n");

describe.each(databases)("CalDAV sync ($dialect)", ({ client }) => {
  layer(CalendarStore.layerMigrated({ tablePrefix: "caldav_sync_" }).pipe(Layer.provide(client)))(
    (it) => {
      it.effect(
        "commits after all pages and multigets, then applies deltas and replaces an expired cursor",
        () =>
          Effect.gen(function* () {
            const fake = makeFakeCalDav();
            const { store, id, sync } = yield* setup(fake, true);
            fake.put("series.ics", ics("series", "Standup", "RRULE:FREQ=DAILY;COUNT=2", override));
            fake.put("dentist.ics", ics("dentist", "Dentist"));
            fake.put("bad.ics", "bad calendar");
            fake.put("bad-xml.ics", null);

            fake.respondOnce(
              ({ body }) => body.includes("<d:sync-token>token-2"),
              new Response(null, { status: 503 }),
            );
            assert.equal((yield* sync.pipe(Effect.flip))._tag, "CalDavError");
            assert.isNull((yield* store.getSyncState(id))?.value.cursor);
            assert.deepEqual(yield* store.listRemoteItems(id), []);

            fake.respondOnce(
              ({ body }) => body.includes("calendar-multiget"),
              new Response(null, {
                status: 429,
                headers: { "retry-after": "80" },
              }),
            );
            const limited = yield* sync.pipe(Effect.flip);
            assert.propertyVal(limited, "retryAfterSeconds", 80);
            assert.isNull((yield* store.getSyncState(id))?.value.cursor);
            assert.deepEqual(yield* store.listRemoteItems(id), []);

            const initial = yield* sync;
            assert.equal(initial.state.cursor, "token-4");
            assert.sameMembers(initial.skipped, [
              fake.collection + "bad.ics",
              fake.collection + "bad-xml.ics",
            ]);
            assert.equal(
              (yield* store.getEvent(id, "series")).value.overrides[0]?.patch?.title,
              "Moved",
            );
            const mirrored = yield* store.listRemoteItems(id);
            assert.lengthOf(mirrored, 2);
            assert.equal(mirrored.find(({ uid }) => uid === "series")?.etag, '"rev-1"');

            const series = yield* store.getEvent(id, "series");
            const calendarBefore = yield* store.getCalendar(id);
            const notifications = yield* store.changes.pipe(Stream.toQueue({ capacity: 8 }));
            assert.equal(yield* Queue.take(notifications), "ready");
            assert.isFalse((yield* sync).changed);
            assert.deepEqual(yield* store.getEvent(id, "series"), series);
            assert.deepEqual(yield* store.getCalendar(id), calendarBefore);
            yield* Effect.yieldNow;
            assert.equal(yield* Queue.size(notifications), 0);

            fake.remove("dentist.ics");
            fake.put("single.ics", ics("single", "Single"));
            assert.isTrue((yield* sync).changed);
            assert.equal((yield* store.getEvent(id, "dentist").pipe(Effect.flip))._tag, "NotFound");

            fake.remove("series.ics");
            fake.expireToken(6);
            const replaced = yield* sync;
            assert.isTrue(replaced.changed);
            assert.equal(replaced.state.cursor, "token-7");
            assert.deepEqual(
              (yield* store.listRemoteItems(id)).map(({ uid }) => uid),
              ["single"],
            );
          }),
      );

      it.effect("keeps the mirror unchanged when the second multiget batch fails", () =>
        Effect.gen(function* () {
          const fake = makeFakeCalDav({ sync: false, ctag: false });
          const { sync, store, id } = yield* setup(fake, false);

          for (let index = 0; index < 51; index++) {
            fake.put(`item-${index}.ics`, ics(`event-${index}`, `Event ${index}`));
          }

          fake.respondOnce(
            ({ body }) => body.includes("calendar-multiget") && body.includes("/item-50.ics"),
            new Response(null, { status: 503 }),
          );

          assert.equal((yield* sync.pipe(Effect.flip))._tag, "CalDavError");
          assert.deepEqual(yield* store.listRemoteItems(id), []);
          assert.isNull((yield* store.getSyncState(id))?.value.lastSyncAt);

          const recovered = yield* sync;
          assert.isTrue(recovered.changed);
          assert.isNull(recovered.state.etag);
          assert.lengthOf(yield* store.listRemoteItems(id), 51);

          const before = fake.requests.length;
          assert.isFalse((yield* sync).changed);
          assert.lengthOf(fake.requests, before + 2);
          assert.include(fake.requests.at(-1)?.body ?? "", "calendar-query");
        }),
      );

      it.effect("uses a collection tag and then diffs resource ETags for fallback sync", () =>
        Effect.gen(function* () {
          const fake = makeFakeCalDav({ sync: false });
          const { sync, store, id } = yield* setup(fake, false);
          fake.put("first.ics", ics("first", "First"));
          fake.put("second.ics", ics("second", "Second"));

          assert.equal((yield* sync).state.etag, "tag-2");
          const before = yield* store.getEvent(id, "first");
          const count = fake.requests.length;
          assert.isFalse((yield* sync).changed);
          assert.lengthOf(fake.requests, count + 1);
          assert.equal(fake.requests.at(-1)?.method, "PROPFIND");

          fake.remove("second.ics");
          fake.put("third.ics", ics("third", "Third"));

          const after = yield* sync;
          assert.equal(after.state.etag, "tag-4");
          assert.isNull(after.state.cursor);
          assert.match(fake.requests.at(-1)?.body ?? "", /third\.ics/);
          assert.notMatch(fake.requests.at(-1)?.body ?? "", /first\.ics/);
          assert.deepEqual(yield* store.getEvent(id, "first"), before);
          assert.deepEqual(
            (yield* store.listRemoteItems(id)).map(({ uid }) => uid),
            ["first", "third"],
          );
        }),
      );
    },
  );
});
