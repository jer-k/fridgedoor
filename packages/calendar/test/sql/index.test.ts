import { PgClient } from "@effect/sql-pg";
import { SqliteClient } from "@effect/sql-sqlite-node";
import { assert, describe, layer } from "@effect/vitest";
import { Effect, Layer, Redacted, Result, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient, Statement, type SqlError } from "effect/sql";
import { IcsError, parse, serialize } from "../../src/ics.ts";
import { RDatePeriod } from "../../src/model.ts";
import {
  CalendarStore,
  InvalidTablePrefix,
  NotFound,
  StaleWrite,
  calendarTables,
  migrateCalendar,
} from "../../src/sql/index.ts";
import { calendar, event, floating, utc } from "../../src/testing.ts";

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

const options = { tablePrefix: "shared_agenda_" };

describe.each(databases)("calendar/sql ($dialect)", ({ client }) => {
  layer(CalendarStore.layerMigrated(options).pipe(Layer.provideMerge(client)))((it) => {
    it.effect("migrates an isolated namespace and stores, expands and deletes series", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const store = yield* CalendarStore;
        const names = yield* calendarTables(options);
        const id = SecureRandom.uuidV4Unsafe();
        const initial = yield* store.createCalendar(calendar({ id }));

        const other = yield* CalendarStore.use((defaultStore) => defaultStore.getCalendar(id)).pipe(
          Effect.provide(CalendarStore.layerMigrated()),
          Effect.result,
        );

        assert.isTrue(Result.isFailure(other));
        assert.deepEqual(yield* migrateCalendar(options), []);
        const migrations = yield* sql`SELECT migration_id FROM ${sql(names.migrations)}`;
        assert.lengthOf(migrations, 3);

        const master = event({
          calendarId: id,
          start: floating("2026-01-01T09:00:00"),
          duration: "PT1H",
          rrule: { freq: "DAILY", count: 3 },
          provider: { source: "google", externalId: "remote", etag: "provider-etag" },
          sequence: 4,
        });

        const created = yield* store.createEvent({ event: master, overrides: [] });
        const occurrence = floating("2026-01-02T09:00:00");
        const moved = utc("2026-02-03T12:00:00Z");

        const [edited] = yield* store.editSeries(
          id,
          master.uid,
          created.version,
          "Pacific/Auckland",
          {
            scope: "this",
            recurrenceId: occurrence,
            patch: { start: moved },
          },
        );

        assert.isDefined(edited);
        assert.deepEqual((yield* store.getEvent(id, master.uid)).value.event, master);

        const expanded = yield* store.occurrences(
          {
            from: "2026-02-03T11:00:00Z",
            to: "2026-02-03T15:00:00Z",
            timeZone: "Pacific/Auckland",
          },
          [id],
        );

        assert.deepEqual(
          expanded.map((item) => item.start),
          [moved],
        );
        assert.isTrue(expanded[0]?.overridden);

        const stale = yield* store.deleteCalendar(id, initial.version).pipe(Effect.flip);
        assert.instanceOf(stale, StaleWrite);
        const snapshot = yield* store.getCalendar(id);
        yield* store.deleteCalendar(id, snapshot.version);
        const orphan = yield* store.getEvent(id, master.uid).pipe(Effect.result);
        assert.isTrue(Result.isFailure(orphan));
        assert.deepEqual(
          yield* sql`SELECT uid FROM ${sql(names.overrides)} WHERE calendar_id = ${id}`,
          [],
        );
      }),
    );

    it.effect("reads each calendar and master payload once and keeps overrides in order", () =>
      Effect.gen(function* () {
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        const otherId = SecureRandom.uuidV4Unsafe();
        const emptyId = SecureRandom.uuidV4Unsafe();
        const name = "Calendar payload marker";
        const description = "Master payload marker".repeat(1024);
        const agenda = calendar({ id, name });
        yield* store.createCalendar(agenda);
        yield* store.createCalendar(calendar({ id: otherId }));
        const empty = calendar({ id: emptyId });
        yield* store.createCalendar(empty);

        const master = event({
          calendarId: id,
          uid: "a",
          description,
          rrule: { freq: "DAILY", count: 24 },
        });

        const overrides = Array.from({ length: 24 }, (_, index) => ({
          recurrenceId: utc(`2026-01-${String(index + 1).padStart(2, "0")}T09:00:00Z`),
          cancelled: false,
          patch: { title: `Occurrence ${index + 1}` },
        }));

        const plain = yield* store.createEvent({
          event: event({ calendarId: id, uid: "b" }),
          overrides: [],
        });

        const created = yield* store.createEvent({
          event: master,
          overrides: overrides.toReversed(),
        });

        const other = yield* store.createEvent({
          event: event({ calendarId: otherId, uid: master.uid }),
          overrides: [],
        });

        const expected = { value: { event: master, overrides }, version: created.version };

        const counts: Array<{ calendar: number; master: number }> = [];

        const countPayloads: Statement.Transformer = (statement) =>
          statement.values.pipe(
            Effect.provideService(Statement.CurrentTransformer, undefined),
            Effect.orDie,
            Effect.tap((rows) =>
              Effect.sync(() => {
                const cells = rows.flat().filter(Schema.is(Schema.String));
                counts.push({
                  calendar: cells.filter((cell) => cell.includes(name)).length,
                  master: cells.filter((cell) => cell.includes(description)).length,
                });
              }),
            ),
            Effect.as(statement),
          );

        const scoped = yield* Effect.gen(function* () {
          const listed = yield* store.listEvents(id);
          const fetched = yield* store.getEvent(id, master.uid);

          const occurrences = yield* store.occurrences(
            {
              from: "2026-01-01T00:00:00Z",
              to: "2026-01-02T00:00:00Z",
              timeZone: "UTC",
            },
            [id, otherId],
          );

          return { listed, fetched, occurrences };
        }).pipe(Effect.provideService(Statement.CurrentTransformer, countPayloads));

        assert.deepEqual(scoped.listed, [expected, plain]);
        assert.deepEqual(scoped.fetched, expected);
        assert.sameMembers(
          scoped.occurrences.map(({ event }) => event.calendarId),
          [id, id, otherId],
        );
        assert.deepEqual(yield* store.listEvents(otherId), [other]);
        assert.deepEqual(yield* store.listEvents(emptyId), []);
        assert.strictEqual(
          yield* store.exportIcs(emptyId),
          serialize({ calendars: [empty], events: [], overrides: [] }),
        );
        assert.instanceOf(yield* store.listEvents(`${id}-missing`).pipe(Effect.flip), NotFound);
        assert.instanceOf(yield* store.getEvent(id, "missing").pipe(Effect.flip), NotFound);

        for (const calendarId of [id, otherId, emptyId]) {
          const current = yield* store.getCalendar(calendarId);
          yield* store.deleteCalendar(calendarId, current.version);
        }

        assert.deepEqual(counts, [
          { calendar: 1, master: 1 },
          { calendar: 0, master: 1 },
          { calendar: 0, master: 1 },
        ]);
      }),
    );

    it.effect("preserves versions on an identical ICS snapshot and removes omitted rows", () =>
      Effect.gen(function* () {
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        const agenda = calendar({ id });
        yield* store.createCalendar(agenda);

        const master = event({ calendarId: id, rrule: { freq: "DAILY", count: 3 } });
        const omitted = event({ calendarId: id, uid: "omitted" });
        const first = { recurrenceId: master.start, cancelled: false, patch: { title: "First" } };
        const second = { recurrenceId: utc("2026-01-02T09:00:00Z"), cancelled: true };

        const overrides = [first, second].map((override) => ({
          calendarId: id,
          uid: master.uid,
          override,
        }));

        const snapshot = serialize({ calendars: [agenda], events: [master, omitted], overrides });

        const apply = Effect.fn(function* (text: string) {
          const current = yield* store.getCalendar(id);
          const state = yield* store.getSyncState(id);

          return yield* store.applyIcsFeed(
            id,
            current.version,
            state?.version ?? null,
            {
              cursor: null,
              etag: null,
              lastSyncAt: null,
            },
            text,
          );
        });

        assert.isTrue((yield* apply(snapshot)).changed);
        const before = yield* store.getCalendar(id);
        const series = yield* store.listEvents(id);
        const initial = yield* store.getEvent(id, master.uid);
        assert.lengthOf(series, 2);
        assert.lengthOf(initial.value.overrides, 2);
        assert.isFalse((yield* apply(snapshot)).changed);
        assert.deepEqual(yield* store.getCalendar(id), before);
        assert.deepEqual(yield* store.listEvents(id), series);

        assert.isTrue(
          (yield* apply(
            serialize({ calendars: [agenda], events: [master], overrides: overrides.slice(0, 1) }),
          )).changed,
        );
        const [remaining] = yield* store.listEvents(id);
        assert.strictEqual(remaining?.value.event.uid, master.uid);
        assert.deepEqual(remaining?.value.overrides, initial.value.overrides.slice(0, 1));
        assert.instanceOf(yield* store.getEvent(id, omitted.uid).pipe(Effect.flip), NotFound);

        const current = yield* store.getCalendar(id);
        yield* store.deleteCalendar(id, current.version);
      }),
    );

    it.effect("loads no series when neither the master nor an override overlaps", () =>
      Effect.gen(function* () {
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        yield* store.createCalendar(calendar({ id }));
        const master = event({ calendarId: id, rrule: { freq: "DAILY", count: 2 } });
        yield* store.createEvent({
          event: master,
          overrides: [
            {
              recurrenceId: master.start,
              cancelled: false,
              patch: { start: utc("2026-02-01T09:00:00Z"), duration: "PT2H" },
            },
            {
              recurrenceId: utc("2026-01-02T09:00:00Z"),
              cancelled: true,
              patch: { start: utc("2026-03-01T09:00:00Z") },
            },
          ],
        });

        const counts: number[] = [];

        const countRows: Statement.Transformer = (statement, sql) =>
          sql<{
            row_count: number;
          }>`SELECT CAST(COUNT(*) AS INTEGER) AS row_count FROM (${statement}) candidates`.pipe(
            Effect.provideService(Statement.CurrentTransformer, undefined),
            Effect.orDie,
            Effect.tap((rows) =>
              Effect.sync(() => {
                for (const { row_count } of rows) counts.push(row_count);
              }),
            ),
            Effect.as(statement),
          );

        const found = yield* store
          .occurrences(
            {
              from: "2026-03-01T08:00:00Z",
              to: "2026-03-01T10:00:00Z",
              timeZone: "UTC",
            },
            [id],
          )
          .pipe(Effect.provideService(Statement.CurrentTransformer, countRows));

        assert.deepEqual(found, []);
        assert.deepEqual(counts, [0]);

        const original = yield* store.occurrences(
          { from: "2026-01-01T08:00:00Z", to: "2026-01-02T10:00:00Z", timeZone: "UTC" },
          [id],
        );

        assert.deepEqual(original, []);

        const current = yield* store.getCalendar(id);
        yield* store.deleteCalendar(id, current.version);
      }),
    );

    it.effect("includes the inherited period end of a floating override in another read zone", () =>
      Effect.gen(function* () {
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        yield* store.createCalendar(calendar({ id, timeZone: "Asia/Tokyo" }));
        const recurrenceId = floating("2026-01-02T09:00:00");

        const master = event({
          calendarId: id,
          start: floating("2026-01-01T09:00:00"),
          duration: "PT1H",
          rdates: [RDatePeriod.make({ start: recurrenceId, duration: "PT6H" })],
        });

        const moved = floating("2026-02-03T09:00:00");
        yield* store.createEvent({
          event: master,
          overrides: [{ recurrenceId, cancelled: false, patch: { start: moved } }],
        });

        const expanded = yield* store.occurrences(
          {
            from: "2026-02-03T22:00:00Z",
            to: "2026-02-03T23:00:00Z",
            timeZone: "America/Los_Angeles",
          },
          [id],
        );

        assert.deepEqual(
          expanded.map(({ start, end }) => ({ start, end })),
          [{ start: moved, end: floating("2026-02-03T15:00:00") }],
        );

        const current = yield* store.getCalendar(id);
        yield* store.deleteCalendar(id, current.version);
      }),
    );

    it.effect("imports detached occurrences without replacing their stored master", () =>
      Effect.gen(function* () {
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        const agenda = calendar({ id, extra: { properties: [["x-local", {}, "text", "keep"]] } });
        yield* store.createCalendar(agenda);

        const master = event({ calendarId: id, rrule: { freq: "DAILY", count: 3 } });
        const first = { recurrenceId: master.start, cancelled: false, patch: { title: "First" } };
        const second = utc("2026-01-02T09:00:00Z");
        const moved = utc("2026-01-02T11:00:00Z");
        yield* store.createEvent({
          event: master,
          overrides: [first, { recurrenceId: second, cancelled: true }],
        });

        const unrelated = event({
          calendarId: id,
          uid: "unrelated",
          start: utc("2026-03-01T09:00:00Z"),
        });

        yield* store.createEvent({ event: unrelated, overrides: [] });

        const current = yield* store.getCalendar(id);

        const detached = {
          calendarId: id,
          uid: master.uid,
          override: { recurrenceId: second, cancelled: false, patch: { start: moved } },
        };

        const payload = serialize({ calendars: [agenda], events: [], overrides: [detached] });
        const result = yield* store.importIcs(id, current.version, payload);
        assert.strictEqual(result.imported, 1);

        const stored = yield* store.getEvent(id, master.uid);
        assert.deepEqual(stored.value.event, master);
        assert.deepInclude(stored.value.overrides, first);
        assert.deepEqual((yield* store.getCalendar(id)).value, agenda);

        const expanded = yield* store.occurrences(
          { from: "2026-01-01T00:00:00Z", to: "2026-01-04T00:00:00Z", timeZone: "UTC" },
          [id],
        );

        assert.deepEqual(
          expanded.map((item) => item.start),
          [master.start, moved, utc("2026-01-03T09:00:00Z")],
        );

        const refresh = yield* store.importIcs(
          id,
          result.version,
          serialize({
            calendars: [agenda],
            events: [{ ...master, title: "Refreshed" }],
            overrides: [
              { ...detached, override: { ...detached.override, patch: { title: "Second" } } },
            ],
          }),
        );

        const refreshed = yield* store.getEvent(id, master.uid);
        assert.strictEqual(refreshed.value.event.title, "Refreshed");
        assert.deepInclude(refreshed.value.overrides, first);
        assert.strictEqual(refreshed.value.overrides[1]?.patch?.title, "Second");
        assert.deepEqual((yield* store.getEvent(id, unrelated.uid)).value.event, unrelated);

        const orphanIcs = serialize({
          calendars: [agenda],
          events: [],
          overrides: [{ ...detached, uid: "orphan" }],
        });

        const invalid = serialize({
          calendars: [agenda],
          events: [{ ...master, title: "Rolled back" }],
          overrides: [
            { ...detached, uid: "orphan" },
            {
              ...detached,
              uid: "orphan",
              override: { ...detached.override, recurrenceId: master.start },
            },
          ],
        });

        const error = yield* store.importIcs(id, refresh.version, invalid).pipe(Effect.flip);
        assert.strictEqual(error._tag, "RecurrenceError");
        assert.deepEqual(yield* store.getEvent(id, master.uid), refreshed);
        assert.strictEqual((yield* store.getCalendar(id)).version, refresh.version);

        const orphan = yield* store.importIcs(id, refresh.version, orphanIcs);
        const repeat = yield* store.importIcs(id, orphan.version, orphanIcs);
        const standalone = yield* store.getEvent(id, "orphan");
        assert.deepEqual(standalone.value.event.start, moved);
        assert.deepEqual(standalone.value.overrides, []);

        yield* store.deleteCalendar(id, repeat.version);
      }),
    );

    it.effect(
      "rejects invalid preserved ICS on writes and reports bad stored feeds as typed errors",
      () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const store = yield* CalendarStore;
          const names = yield* calendarTables(options);
          const id = SecureRandom.uuidV4Unsafe();
          const agenda = calendar({ id });
          const extra = { components: ["garbage"] };

          assert.instanceOf(
            yield* store.createCalendar({ ...agenda, extra }).pipe(Effect.flip),
            IcsError,
          );
          const created = yield* store.createCalendar(agenda);
          assert.instanceOf(
            yield* store.updateCalendar({ ...agenda, extra }, created.version).pipe(Effect.flip),
            IcsError,
          );

          const master = event({ calendarId: id });
          assert.instanceOf(
            yield* store
              .createEvent({ event: { ...master, extra }, overrides: [] })
              .pipe(Effect.flip),
            IcsError,
          );
          assert.instanceOf(
            yield* store
              .createEvent({
                event: master,
                overrides: [{ recurrenceId: master.start, cancelled: false, patch: { extra } }],
              })
              .pipe(Effect.flip),
            IcsError,
          );
          assert.deepEqual(yield* store.getCalendar(id), created);
          assert.deepEqual(yield* store.listEvents(id), []);
          const exported = yield* store.exportIcs(id);
          assert.strictEqual((yield* Effect.fromResult(parse(exported))).calendars[0]?.id, id);

          yield* sql`UPDATE ${sql(names.calendars)} SET data = ${JSON.stringify({ ...agenda, extra })} WHERE id = ${id}`;
          assert.instanceOf(yield* store.exportIcs(id).pipe(Effect.flip), IcsError);
          yield* store.deleteCalendar(id, created.version);
        }),
    );

    it.effect("filters by a large set of calendar IDs with global ordering and limits", () =>
      Effect.gen(function* () {
        const store = yield* CalendarStore;
        const firstId = SecureRandom.uuidV4Unsafe();
        const secondId = SecureRandom.uuidV4Unsafe();
        yield* store.createCalendar(calendar({ id: firstId }));
        yield* store.createCalendar(calendar({ id: secondId }));

        const early = event({ calendarId: firstId });
        const late = event({ calendarId: secondId, start: utc("2026-01-02T09:00:00Z") });
        yield* store.createEvent({ event: early, overrides: [] });
        yield* store.createEvent({ event: late, overrides: [] });

        const ids = [
          secondId,
          ...Array.from({ length: 34_000 }, (_, index) => `missing-${index}`),
          firstId,
          firstId,
        ];

        const range = { from: "2026-01-01T00:00:00Z", to: "2026-01-03T00:00:00Z", timeZone: "UTC" };

        const expanded = yield* store.occurrences(range, ids);
        assert.deepEqual(
          expanded.map(({ start }) => start),
          [early.start, late.start],
        );
        const limited = yield* store.occurrences({ ...range, limit: 1 }, ids).pipe(Effect.flip);
        assert.strictEqual(limited._tag, "OccurrenceLimitExceeded");

        for (const id of [firstId, secondId]) {
          const current = yield* store.getCalendar(id);
          yield* store.deleteCalendar(id, current.version);
        }
      }),
    );

    it.effect("validates calendar, event and override writes with their stored schemas", () =>
      Effect.gen(function* () {
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        const value = calendar({ id });

        const invalidCalendar = yield* store
          .createCalendar({ ...value, timeZone: "invalid" })
          .pipe(Effect.flip);

        assert.instanceOf(invalidCalendar, Schema.SchemaError);
        yield* store.createCalendar(value);

        const master = event({ calendarId: id });
        const before = yield* store.getCalendar(id);

        const invalidEvent = yield* store
          .createEvent({
            event: { ...master, sequence: -1 },
            overrides: [],
          })
          .pipe(Effect.flip);

        assert.instanceOf(invalidEvent, Schema.SchemaError);

        const invalidOverride = yield* store
          .createEvent({
            event: master,
            overrides: [{ recurrenceId: master.start, cancelled: false, patch: { sequence: -1 } }],
          })
          .pipe(Effect.flip);

        assert.instanceOf(invalidOverride, Schema.SchemaError);
        assert.deepEqual(yield* store.getCalendar(id), before);
        assert.deepEqual(yield* store.listEvents(id), []);

        yield* store.deleteCalendar(id, before.version);
      }),
    );

    it.effect("checks sync state and rolls back a split when its new UID exists", () =>
      Effect.gen(function* () {
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        yield* store.createCalendar(calendar({ id }));
        const master = event({ calendarId: id, rrule: { freq: "DAILY", count: 3 } });
        const original = yield* store.createEvent({ event: master, overrides: [] });
        yield* store.createEvent({ event: { ...master, uid: "existing" }, overrides: [] });
        const before = yield* store.getCalendar(id);

        const conflict = yield* store
          .editSeries(id, master.uid, original.version, "UTC", {
            scope: "following",
            recurrenceId: utc("2026-01-02T09:00:00Z"),
            patch: { title: "Edited" },
            newUid: "existing",
          })
          .pipe(Effect.flip);

        assert.instanceOf(conflict, StaleWrite);
        assert.deepEqual(yield* store.getEvent(id, master.uid), original);
        assert.deepEqual(yield* store.getCalendar(id), before);

        assert.isNull(yield* store.getSyncState(id));
        const state = { cursor: "token", etag: "feed-tag", lastSyncAt: "2026-01-01T12:00:00Z" };
        const stored = yield* store.putSyncState(id, state, null);
        assert.deepEqual(yield* store.getSyncState(id), stored);
        const duplicate = yield* store.putSyncState(id, state, null).pipe(Effect.flip);
        assert.instanceOf(duplicate, StaleWrite);
        const next = yield* store.putSyncState(id, { ...state, cursor: null }, stored.version);
        assert.notEqual(next.version, stored.version);
        const current = yield* store.getCalendar(id);
        yield* store.deleteCalendar(id, current.version);
      }),
    );

    it.effect("accepts one of two concurrent writes using the same version", () =>
      Effect.gen(function* () {
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        yield* store.createCalendar(calendar({ id }));
        const master = event({ calendarId: id });
        const saved = yield* store.createEvent({ event: master, overrides: [] });

        const attempts = ["First", "Second"].map((title) =>
          store
            .updateEvent({ event: { ...master, title }, overrides: [] }, saved.version)
            .pipe(Effect.result),
        );

        const results = yield* Effect.all(attempts, { concurrency: "unbounded" });
        const winners = results.filter(Result.isSuccess);
        const losers = results.filter(Result.isFailure);
        assert.lengthOf(winners, 1);
        assert.lengthOf(losers, 1);
        assert.instanceOf(losers[0]?.failure, StaleWrite);
        assert.deepEqual(yield* store.getEvent(id, master.uid), winners[0]?.success);

        const final = yield* store.getCalendar(id);
        yield* store.deleteCalendar(id, final.version);
      }),
    );

    it.effect("validates the prefix before any migration is run", () =>
      Effect.gen(function* () {
        const error = yield* migrateCalendar({ tablePrefix: "bad-prefix!" }).pipe(Effect.flip);
        assert.instanceOf(error, InvalidTablePrefix);
      }),
    );
  });
});
