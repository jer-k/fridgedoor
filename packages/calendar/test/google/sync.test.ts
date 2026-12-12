import { PgClient } from "@effect/sql-pg";
import { SqliteClient } from "@effect/sql-sqlite-node";
import { assert, describe, layer } from "@effect/vitest";
import { Effect, Layer, Queue, Redacted, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient, type SqlError, Statement } from "effect/sql";
import { inspect } from "node:util";
import { GoogleCalendarError, isRetryableGoogleError } from "../../src/google-api.ts";
import { GoogleAccessToken } from "../../src/google-auth.ts";
import { syncGoogleCalendar } from "../../src/google-sync.ts";
import { CalendarStore, calendarTables } from "../../src/sql/index.ts";
import { RemoteInstance } from "../../src/sql/model.ts";
import { calendar, event, utc, zoned } from "../../src/testing.ts";
import { allDay, fakeClientId, fakeClientSecret, makeFakeGoogle, timed } from "./fake-google.ts";
import type { FakeGoogle } from "./fake-google.ts";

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

const options = { tablePrefix: "google_sync_" };

const la = "America/Los_Angeles";

const googleId = "family@example.test";

const range = { from: "2026-03-01T00:00:00Z", to: "2026-04-01T00:00:00Z", timeZone: la };

const seed = (fake: FakeGoogle) => {
  fake.addCalendar(googleId, { summary: "Family", timeZone: la, primary: true });
  fake.putEvent(googleId, {
    id: "dentist",
    iCalUID: "dentist@google.com",
    status: "confirmed",
    summary: "Dentist",
    start: timed("2026-03-04T09:00:00-08:00", la),
    end: timed("2026-03-04T10:00:00-08:00", la),
  });
  fake.putEvent(googleId, {
    id: "standup",
    iCalUID: "standup@google.com",
    status: "confirmed",
    summary: "Standup",
    start: timed("2026-03-02T09:00:00-08:00", la),
    end: timed("2026-03-02T09:15:00-08:00", la),
    recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=4"],
  });
  fake.putEvent(googleId, {
    id: "standup_20260309T160000Z",
    iCalUID: "standup@google.com",
    status: "confirmed",
    recurringEventId: "standup",
    originalStartTime: timed("2026-03-09T09:00:00-07:00", la),
    summary: "Standup (late)",
    start: timed("2026-03-09T11:00:00-07:00", la),
    end: timed("2026-03-09T11:15:00-07:00", la),
  });
  fake.putEvent(googleId, {
    id: "standup_20260316T160000Z",
    status: "cancelled",
    recurringEventId: "standup",
    originalStartTime: timed("2026-03-16T09:00:00-07:00", la),
  });
  fake.putEvent(googleId, {
    id: "camp",
    iCalUID: "camp@google.com",
    status: "confirmed",
    summary: "Camp",
    start: allDay("2026-03-20"),
    end: allDay("2026-03-23"),
  });
  fake.putEvent(googleId, { id: "deleted-before-sync", status: "cancelled" });
};

const setup = Effect.fn(function* () {
  const store = yield* CalendarStore;
  const id = SecureRandom.uuidV4Unsafe();
  yield* store.createCalendar(calendar({ id, timeZone: la }));
  const fake = makeFakeGoogle();
  seed(fake);

  const credentials = GoogleAccessToken.layerRefreshToken({
    clientId: fakeClientId,
    clientSecret: fakeClientSecret,
    refreshToken: fake.issueRefreshToken(),
  }).pipe(Layer.provide(fake.layer));

  const sync = syncGoogleCalendar(id, googleId, { pageSize: 2 }).pipe(
    Effect.provide(Layer.merge(credentials, fake.layer)),
  );

  const titles = Effect.map(store.occurrences(range, [id]), (occurrences) =>
    occurrences.map(({ event, start }) => `${start.value} ${event.title}`),
  );

  return { store, id, fake, sync, titles };
});

const eventRequests = (fake: FakeGoogle) =>
  fake.requests.filter(({ path }) => path.endsWith("/events"));

describe.each(databases)("Google sync ($dialect)", ({ client }) => {
  layer(CalendarStore.layerMigrated(options).pipe(Layer.provideMerge(client)))((it) => {
    it.effect("pages a full sync to the end and stores the token only with the last page", () =>
      Effect.gen(function* () {
        const { store, id, fake, sync, titles } = yield* setup();

        fake.failNext((path) => path.endsWith("/events") && eventRequests(fake).length === 3, {
          status: 500,
        });

        const failure = yield* sync.pipe(Effect.flip);
        assert.isTrue(failure instanceof GoogleCalendarError && isRetryableGoogleError(failure));
        assert.equal(failure instanceof GoogleCalendarError && failure.kind, "unavailable");

        const failed = yield* store.getSyncState(id);
        assert.isNull(failed?.value.cursor);
        assert.equal(failed?.value.failureCount, 1);
        assert.equal(failed?.value.lastError, "Google Calendar returned HTTP 500");
        assert.deepEqual(yield* store.listEvents(id), []);

        const first = yield* sync;
        assert.isTrue(first.changed);
        assert.isTrue(first.full);
        assert.deepEqual(first.skipped, []);
        assert.isString(first.state.cursor);
        assert.equal(first.state.failureCount, 0);
        assert.isNull(first.state.lastError);

        const pages = eventRequests(fake).slice(3);
        assert.lengthOf(pages, 3);

        for (const { params } of pages) {
          assert.equal(params.get("singleEvents"), "false");
          assert.equal(params.get("showDeleted"), "true");
          assert.isNull(params.get("syncToken"));
        }

        assert.deepEqual(
          pages.map(({ params }) => params.get("pageToken")),
          [null, "page-2", "page-4"],
        );

        assert.deepEqual(yield* titles, [
          "2026-03-02T09:00:00 Standup",
          "2026-03-04T09:00:00 Dentist",
          "2026-03-09T11:00:00 Standup (late)",
          "2026-03-20 Camp",
          "2026-03-23T09:00:00 Standup",
        ]);

        const placements = yield* store.listRemoteItems(id);
        const moved = placements.find(({ id }) => id === "standup_20260309T160000Z");
        assert.equal(moved?.uid, "standup@google.com");
        assert.isString(moved?.recurrenceKey);
        assert.match(moved?.etag ?? "", /^"etag-\d+"$/);
        assert.isUndefined(placements.find(({ id }) => id === "deleted-before-sync"));
      }),
    );

    it.effect(
      "applies incremental changes atomically and leaves versions alone on a no-op sync",
      () =>
        Effect.gen(function* () {
          const { store, id, fake, sync, titles } = yield* setup();
          yield* sync;
          const changes = yield* store.changes.pipe(Stream.toQueue({ capacity: 8 }));
          assert.equal(yield* Queue.take(changes), "ready");

          const calendarBefore = yield* store.getCalendar(id);
          const eventsBefore = yield* store.listEvents(id);
          const stateBefore = yield* store.getSyncState(id);
          const statements: string[] = [];

          const noop = yield* sync.pipe(
            Effect.provideService(Statement.CurrentTransformer, (statement) => {
              statements.push(statement.compile()[0]);

              return Effect.succeed(statement);
            }),
          );

          assert.isFalse(statements.some((sql) => sql.includes("google_sync_remote_events")));
          assert.isFalse(noop.changed);
          assert.isFalse(noop.full);
          const stateAfter = yield* store.getSyncState(id);
          assert.deepEqual(stateAfter?.value, noop.state);
          assert.notEqual(stateAfter?.version, stateBefore?.version);
          assert.isString(eventRequests(fake).at(-1)?.params.get("syncToken"));
          assert.deepEqual(yield* store.getCalendar(id), calendarBefore);
          assert.deepEqual(yield* store.listEvents(id), eventsBefore);
          yield* Effect.yieldNow;
          assert.equal(yield* Queue.size(changes), 0);

          fake.putEvent(googleId, {
            id: "dentist",
            iCalUID: "dentist@google.com",
            status: "confirmed",
            summary: "Dentist (moved)",
            start: timed("2026-03-05T09:00:00-08:00", la),
            end: timed("2026-03-05T10:00:00-08:00", la),
          });
          fake.cancelEvent(googleId, "camp");
          fake.cancelEvent(googleId, "standup_20260309T160000Z");
          fake.putEvent(googleId, {
            id: "standup_20260323T160000Z",
            iCalUID: "standup@google.com",
            status: "confirmed",
            recurringEventId: "standup",
            originalStartTime: timed("2026-03-23T09:00:00-07:00", la),
            summary: "Standup (retro)",
            start: timed("2026-03-23T09:00:00-07:00", la),
            end: timed("2026-03-23T10:00:00-07:00", la),
          });

          const incremental = yield* sync;
          assert.isTrue(incremental.changed);
          assert.isFalse(incremental.full);
          assert.notEqual(incremental.state.cursor, noop.state.cursor);
          assert.equal(yield* Queue.take(changes), "changed");

          assert.deepEqual(yield* titles, [
            "2026-03-02T09:00:00 Standup",
            "2026-03-05T09:00:00 Dentist (moved)",
            "2026-03-23T09:00:00 Standup (retro)",
          ]);
          assert.notEqual((yield* store.getCalendar(id)).version, calendarBefore.version);
        }),
    );

    it.effect("skips one invalid instance without changing the stored master or siblings", () =>
      Effect.gen(function* () {
        const { store, id, fake, sync } = yield* setup();
        const first = yield* sync;
        const before = yield* store.getEvent(id, "standup@google.com");

        fake.putEvent(googleId, {
          id: "backwards-standup",
          iCalUID: "standup@google.com",
          recurringEventId: "standup",
          originalStartTime: timed("2026-03-23T09:00:00-07:00", la),
          start: timed("2026-03-23T11:00:00-07:00", la),
          end: timed("2026-03-23T10:00:00-07:00", la),
        });

        const next = yield* sync;

        assert.isFalse(next.changed);
        assert.isFalse(next.full);
        assert.deepEqual(next.skipped, ["backwards-standup"]);
        assert.notEqual(next.state.cursor, first.state.cursor);
        assert.deepEqual(yield* store.getEvent(id, "standup@google.com"), before);
      }),
    );

    it.effect(
      "skips malformed items, applies valid items and advances the incremental cursor",
      () =>
        Effect.gen(function* () {
          const { store, id, fake, sync } = yield* setup();
          const first = yield* sync;

          fake.putEvent(googleId, { id: "bad-event", recurrence: ["RRULE:FREQ=DAILY", 3] });
          fake.putEvent(googleId, {
            id: "good-event",
            iCalUID: "good@google.com",
            summary: "Good event",
            start: allDay("2026-03-28"),
            end: allDay("2026-03-29"),
          });

          const next = yield* sync;

          assert.isTrue(next.changed);
          assert.isFalse(next.full);
          assert.deepEqual(next.skipped, ["bad-event"]);
          assert.notEqual(next.state.cursor, first.state.cursor);
          assert.equal(
            (yield* store.getEvent(id, "good@google.com")).value.event.title,
            "Good event",
          );
          assert.deepEqual((yield* sync).skipped, []);
        }),
    );

    it.effect("runs a full resync after 410 and drops events deleted meanwhile", () =>
      Effect.gen(function* () {
        const { store, id, fake, sync, titles } = yield* setup();
        const first = yield* sync;
        fake.dropEvent(googleId, "dentist");
        fake.expireSyncTokens();
        const start = eventRequests(fake).length;

        const resynced = yield* sync;
        assert.isTrue(resynced.changed);
        assert.isTrue(resynced.full);
        assert.notEqual(resynced.state.cursor, first.state.cursor);

        const requests = eventRequests(fake).slice(start);
        assert.isString(requests[0]?.params.get("syncToken"));
        assert.isTrue(requests.slice(1).every(({ params }) => params.get("syncToken") === null));
        assert.notInclude((yield* titles).join("\n"), "Dentist");
        assert.isUndefined((yield* store.listRemoteItems(id)).find(({ id }) => id === "dentist"));

        const calendarBefore = yield* store.getCalendar(id);
        fake.expireSyncTokens();
        assert.isFalse((yield* sync).changed);
        assert.deepEqual(yield* store.getCalendar(id), calendarBefore);
      }),
    );

    it.effect("repairs a legacy spring-gap instance when Google returns it again", () =>
      Effect.gen(function* () {
        const { store, id, fake, sync } = yield* setup();
        const uid = "spring@google.com";
        const instanceId = "spring_20260308T100000Z";
        const originalKey = "instant:2026-03-08T10:00:00Z";
        const slotId = JSON.stringify([uid, `${originalKey}:gap:2026-03-08T02:00:00`]);

        const occurrences = Effect.map(store.occurrences(range, [id]), (slots) =>
          slots.filter((slot) => slot.uid === uid),
        );

        const placement = Effect.map(store.listRemoteItems(id), (items) =>
          items.find((item) => item.id === instanceId),
        );

        fake.putEvent(googleId, {
          id: "spring",
          iCalUID: uid,
          start: timed("2026-03-07T02:00:00-08:00", la),
          end: timed("2026-03-07T03:00:00-08:00", la),
          recurrence: ["RRULE:FREQ=DAILY;COUNT=3"],
        });
        fake.putEvent(googleId, {
          id: instanceId,
          recurringEventId: "spring",
          originalStartTime: timed("2026-03-08T03:00:00-07:00"),
          summary: "Moved",
          start: timed("2026-03-08T03:30:00-07:00", la),
          end: timed("2026-03-08T04:30:00-07:00", la),
        });

        assert.isTrue((yield* sync).full);
        const fresh = yield* occurrences;
        const freshPlacement = yield* placement;
        const state = yield* store.getSyncState(id);

        assert.lengthOf(fresh, 3);
        assert.deepInclude(fresh[1], {
          id: slotId,
          startInstant: "2026-03-08T10:30:00Z",
          endInstant: "2026-03-08T11:30:00Z",
          overridden: true,
        });
        assert.isDefined(freshPlacement);
        assert.equal(freshPlacement.recurrenceKey, originalKey);
        assert.isNotNull(state);

        const patch = {
          title: "Moved",
          start: zoned("2026-03-08T03:30:00", la),
          end: zoned("2026-03-08T04:30:00", la),
        };

        const legacyId = zoned("2026-03-08T03:00:00", la);

        yield* store.applyRemoteChanges(
          id,
          (yield* store.getCalendar(id)).version,
          state.version,
          state.value,
          {
            replace: false,
            removals: [],
            upserts: [
              {
                id: instanceId,
                seriesId: "spring",
                etag: freshPlacement.etag,
                entry: RemoteInstance.make({
                  override: { recurrenceId: legacyId, cancelled: false, patch },
                  standalone: event({ ...patch, uid: instanceId, calendarId: id }),
                }),
              },
            ],
          },
        );

        assert.lengthOf(yield* occurrences, 4);
        assert.deepEqual(yield* placement, freshPlacement);
        assert.isFalse((yield* sync).changed);
        assert.deepEqual(
          (yield* store.getEvent(id, uid)).value.overrides.map(({ recurrenceId }) => recurrenceId),
          [legacyId],
        );

        fake.expireSyncTokens();
        const resynced = yield* sync;

        assert.isTrue(resynced.full);
        assert.isTrue(resynced.changed);
        assert.deepEqual(yield* occurrences, fresh);
        assert.deepEqual(yield* placement, freshPlacement);
        assert.deepEqual(
          (yield* store.getEvent(id, uid)).value.overrides.map(({ recurrenceId }) => recurrenceId),
          [utc("2026-03-08T10:00:00Z")],
        );

        fake.cancelEvent(googleId, instanceId);
        const cancelled = yield* sync;

        assert.isFalse(cancelled.full);
        assert.isTrue(cancelled.changed);
        assert.deepEqual(yield* occurrences, fresh.toSpliced(1, 1));
        assert.equal((yield* placement)?.recurrenceKey, originalKey);
      }),
    );

    it.effect("records rate limits as retryable failures and keeps the token and events", () =>
      Effect.gen(function* () {
        const { store, id, fake, sync } = yield* setup();
        const first = yield* sync;
        const before = yield* store.listEvents(id);

        fake.failNext("/events", { status: 403, reason: "rateLimitExceeded", retryAfter: "120" });
        const limited = yield* sync.pipe(Effect.flip);
        assert.instanceOf(limited, GoogleCalendarError);

        if (!(limited instanceof GoogleCalendarError)) return;

        assert.equal(limited.kind, "rateLimited");
        assert.equal(limited.retryAfterSeconds, 120);
        assert.isTrue(isRetryableGoogleError(limited));

        fake.failNext("/events", { status: 429 });
        const throttled = yield* sync.pipe(Effect.flip);
        assert.equal(throttled instanceof GoogleCalendarError && throttled.kind, "rateLimited");

        fake.failNext("/events", { status: 403, reason: "forbidden" });
        const forbidden = yield* sync.pipe(Effect.flip);
        assert.equal(forbidden instanceof GoogleCalendarError && forbidden.kind, "forbidden");

        const state = yield* store.getSyncState(id);
        assert.equal(state?.value.cursor, first.state.cursor);
        assert.equal(state?.value.failureCount, 3);
        assert.equal(state?.value.lastSyncAt, first.state.lastSyncAt);
        assert.deepEqual(yield* store.listEvents(id), before);

        const recovered = yield* sync;
        assert.equal(recovered.state.failureCount, 0);
        assert.isNull(recovered.state.lastError);
      }),
    );

    it.effect("retries once after a 401 and reports revoked refresh tokens", () =>
      Effect.gen(function* () {
        const { store, id, fake } = yield* setup();
        const refreshToken = fake.issueRefreshToken();

        const sync = syncGoogleCalendar(id, googleId).pipe(
          Effect.provide(
            Layer.merge(
              GoogleAccessToken.layerRefreshToken({
                clientId: fakeClientId,
                clientSecret: fakeClientSecret,
                refreshToken,
              }).pipe(Layer.provide(fake.layer)),
              fake.layer,
            ),
          ),
        );

        yield* sync;
        fake.expireAccessTokens();
        yield* sync;
        assert.lengthOf(
          fake.requests.filter(({ path }) => path === "/token"),
          2,
        );

        fake.revoke(refreshToken);
        fake.expireAccessTokens();
        const revoked = yield* sync.pipe(Effect.flip);
        assert.equal(revoked instanceof GoogleCalendarError && revoked.kind, "revoked");

        const state = yield* store.getSyncState(id);
        assert.include(state?.value.lastError ?? "", "7 days");

        const rendered = inspect([revoked, state], { depth: 10 }) + JSON.stringify(state);

        for (const secret of fake.secrets()) assert.notInclude(rendered, secret);
      }),
    );

    it.effect("shows orphan instances standalone until their master arrives", () =>
      Effect.gen(function* () {
        const { store, id, fake, sync, titles } = yield* setup();

        const orphan = {
          id: "invite_20260311T170000Z",
          iCalUID: "invite@google.com",
          status: "confirmed",
          recurringEventId: "invite",
          originalStartTime: timed("2026-03-11T10:00:00-07:00", la),
          summary: "One invited occurrence",
          start: timed("2026-03-11T10:00:00-07:00", la),
          end: timed("2026-03-11T11:00:00-07:00", la),
        };

        fake.putEvent(googleId, orphan);
        yield* sync;
        assert.include(yield* titles, "2026-03-11T10:00:00 One invited occurrence");
        assert.deepEqual(
          (yield* store.getEvent(id, orphan.id)).value.event.start,
          zoned("2026-03-11T10:00:00", la),
        );

        fake.putEvent(googleId, {
          id: "invite",
          iCalUID: "invite@google.com",
          status: "confirmed",
          summary: "Weekly invite",
          start: timed("2026-03-04T10:00:00-08:00", la),
          end: timed("2026-03-04T11:00:00-08:00", la),
          recurrence: ["RRULE:FREQ=WEEKLY;COUNT=3"],
        });
        yield* sync;

        const current = yield* titles;
        assert.include(current, "2026-03-04T10:00:00 Weekly invite");
        assert.include(current, "2026-03-11T10:00:00 One invited occurrence");
        assert.include(current, "2026-03-18T10:00:00 Weekly invite");
        assert.lengthOf(
          current.filter((line) => line.includes("invite") || line.includes("invited")),
          3,
        );
        assert.equal((yield* store.getEvent(id, orphan.id).pipe(Effect.flip))._tag, "NotFound");

        fake.cancelEvent(googleId, "invite");
        yield* sync;
        assert.notMatch((yield* titles).join("\n"), /invite/);

        const sql = yield* SqlClient.SqlClient;
        const names = yield* calendarTables(options);
        const latest = yield* store.getCalendar(id);
        yield* store.deleteCalendar(id, latest.version);

        const rows = yield* sql`
          SELECT remote_id FROM ${sql(names.remoteEvents)} WHERE calendar_id = ${id}
        `;

        assert.lengthOf(rows, 0);
      }),
    );
  });
});
