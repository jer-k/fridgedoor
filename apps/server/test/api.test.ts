import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, layer } from "@effect/vitest";
import { parse } from "@fridgedoor/calendar/ics";
import { calendarTables } from "@fridgedoor/calendar/sql";
import { calendar, event, utc } from "@fridgedoor/calendar/testing";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import {
  CalendarFeedUnavailable,
  Conflict,
  IcsUploadTooLarge,
  InvalidCalendarRequest,
  NotFound,
  ReadOnlyCalendar,
  SubscriptionFeedError,
} from "@fridgedoor/domain/calendar";
import type { DatabaseDialect } from "@fridgedoor/domain/health";
import { ConfigProvider, Deferred, Effect, Fiber, Layer, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { SqlClient, Statement } from "effect/sql";
import { TestClock } from "effect/testing";
import { ApiLive } from "../src/api.ts";
import { ownersTable, subscriptionsTable } from "../src/migrations/index.ts";
import { layerUrl } from "../src/database.ts";
import { IcsFeedPolicy } from "../src/ics-feed-network.ts";
import { googleUrl, ics, icloudUrl, makeFakeFeed, vevent } from "./fake-ics-feed.ts";

const tablePrefix = "api_test_calendar_";

const uploadLimit = 1024;

const occurrenceRange = {
  from: "2026-01-01T00:00:00Z",
  to: "2026-01-03T00:00:00Z",
  timeZone: "UTC",
};

const TestServer = (
  url: string,
  statements: string[],
  feeds: Layer.Layer<HttpClient.HttpClient>,
) => {
  const collect: Statement.Transformer = (statement) =>
    Effect.sync(() => {
      const [query] = statement.compile();
      statements.push(query);

      return statement;
    });

  return HttpRouter.serve(ApiLive, {
    disableListenLog: true,
    disableLogger: true,
    middleware: Effect.provideService(Statement.CurrentTransformer, collect),
  }).pipe(
    Layer.provide(feeds),
    Layer.provide(IcsFeedPolicy.layer),
    Layer.provide(
      ConfigProvider.layer(ConfigProvider.fromUnknown({ CALENDAR_ICS_MAX_BYTES: uploadLimit })),
    ),
    Layer.provideMerge(layerUrl(url, tablePrefix)),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );
};

const pgUrl = process.env["TEST_DATABASE_URL"];

const databases: ReadonlyArray<{ dialect: DatabaseDialect; url: string }> = [
  { dialect: "sqlite", url: ":memory:" },
  ...(pgUrl === undefined ? [] : [{ dialect: "pg" as const, url: pgUrl }]),
];

describe.each(databases)("$dialect", ({ dialect, url }) => {
  const statements: string[] = [];

  const fake = makeFakeFeed();

  layer(TestServer(url, statements, fake.layer))((it) => {
    it.effect("reports a healthy database", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const health = yield* client.system.health();
        assert.strictEqual(health.status, "ok");
        assert.strictEqual(health.database, dialect);
      }),
    );

    it.effect("creates, updates, reads and deletes members and owned calendars", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const memberId = SecureRandom.uuidV4Unsafe();
        const calendarId = SecureRandom.uuidV4Unsafe();

        const member = yield* client.members.create({
          payload: {
            id: memberId,
            name: "Ada",
            colour: "#112233",
          },
        });

        const memberParams = { memberId };
        const params = { calendarId };

        const updated = yield* client.members.update({
          params: memberParams,
          payload: { ...member, name: "Ada L." },
        });

        assert.deepEqual(yield* client.members.get({ params: memberParams }), updated);
        assert.deepInclude(yield* client.members.list(), updated);

        const unknownOwner = yield* client.calendars
          .create({
            payload: { value: calendar({ id: calendarId }), ownerId: "missing", source: "local" },
          })
          .pipe(Effect.flip);

        assert.instanceOf(unknownOwner, NotFound);

        const created = yield* client.calendars.create({
          payload: { value: calendar({ id: calendarId }), ownerId: member.id, source: "local" },
        });

        const changed = yield* client.calendars.update({
          params,
          payload: { ...created, value: { ...created.value, name: "Shared" }, source: "caldav" },
        });

        assert.deepEqual(yield* client.calendars.get({ params }), changed);
        assert.deepInclude(yield* client.calendars.list(), changed);

        const protectedMember = yield* client.members.remove({
          params: memberParams,
          query: { version: updated.version },
          responseMode: "response-only",
        });

        assert.strictEqual(protectedMember.status, 409);
        assert.strictEqual(
          (yield* client.calendars.remove({
            params,
            query: { version: changed.version },
            responseMode: "response-only",
          })).status,
          204,
        );
        yield* client.members.remove({ params: memberParams, query: { version: updated.version } });
        assert.instanceOf(
          yield* client.members.get({ params: memberParams }).pipe(Effect.flip),
          NotFound,
        );
      }),
    );

    it.effect("creates, refreshes, reconfigures and removes a read-only ICS subscription", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const sql = yield* SqlClient.SqlClient;
        const calendarId = SecureRandom.uuidV4Unsafe();
        const params = { calendarId };

        const payload = {
          value: calendar({ id: calendarId, name: "Household plans", colour: "#112233" }),
          source: "ics" as const,
          ownerId: null,
          url: googleUrl,
        };

        fake.replies.set(googleUrl, { kind: "status", status: 404 });

        const rejected = yield* client.calendars.create({ payload }).pipe(Effect.flip);
        assert.instanceOf(rejected, SubscriptionFeedError);
        assert.equal(rejected.message, "Feed returned HTTP 404");
        assert.instanceOf(yield* client.calendars.get({ params }).pipe(Effect.flip), NotFound);

        fake.replies.set(googleUrl, {
          kind: "snapshot",
          body: ics(vevent("meeting", "Original")),
          etag: '"1"',
        });

        const created = yield* client.calendars.create({ payload });

        assert.equal(created.value.name, payload.value.name);
        assert.equal(created.value.colour, payload.value.colour);
        assert.notProperty(created, "url");
        assert.equal(created.sync?.pollIntervalSeconds, 900);
        assert.isString(created.sync?.lastSyncAt);
        assert.isString(created.sync?.nextAttemptAt);
        assert.deepEqual(yield* client.calendars.get({ params }), created);
        assert.deepInclude(yield* client.calendars.list(), created);

        const eventParams = { calendarId, uid: "meeting" };
        const entry = yield* client.events.get({ params: eventParams });

        const forbidden = yield* Effect.all([
          client.events
            .create({ params, payload: { event: event({ calendarId }), overrides: [] } })
            .pipe(Effect.flip),
          client.events.update({ params: eventParams, payload: entry }).pipe(Effect.flip),
          client.events
            .remove({ params: eventParams, query: { version: entry.version } })
            .pipe(Effect.flip),
          client.events
            .edit({
              params: eventParams,
              payload: {
                version: entry.version,
                timeZone: "UTC",
                edit: { scope: "all", patch: { title: "Edit" } },
              },
            })
            .pipe(Effect.flip),
          client.calendars
            .importIcs({ params, query: { version: created.version }, payload: ics() })
            .pipe(Effect.flip),
        ]);

        for (const failure of forbidden) {
          assert.instanceOf(failure, ReadOnlyCalendar);
          assert.deepEqual(failure, new ReadOnlyCalendar({ id: calendarId }));
        }

        fake.replies.set(googleUrl, {
          kind: "snapshot",
          body: ics(vevent("meeting", "Refreshed")),
          etag: '"2"',
        });

        const refreshed = yield* client.calendars.refresh({ params });

        assert.notEqual(refreshed.version, created.version);
        assert.equal(
          (yield* client.events.get({ params: eventParams })).value.event.title,
          "Refreshed",
        );
        assert.equal(fake.requests.at(-1)?.etag, '"1"');

        const apple = icloudUrl.replace("webcal://", "https://");
        fake.replies.set(apple, {
          kind: "snapshot",
          body: ics(vevent("new", "From iCloud")),
          etag: '"2"',
        });

        const updated = yield* client.calendars.update({
          params,
          payload: { ...refreshed, url: icloudUrl, pollIntervalSeconds: 120, enabled: false },
        });

        assert.equal(fake.requests.at(-1)?.url, apple);
        assert.isUndefined(fake.requests.at(-1)?.etag);
        assert.equal(updated.sync?.pollIntervalSeconds, 120);
        assert.isFalse(updated.sync?.enabled);
        assert.isNull(updated.sync?.nextAttemptAt);
        assert.deepEqual(
          (yield* client.events.list({ params })).map(({ value }) => value.event.uid),
          ["new"],
        );
        assert.equal((yield* client.calendars.refresh({ params })).version, updated.version);

        yield* client.calendars.remove({ params, query: { version: updated.version } });

        const rows = yield* sql`SELECT calendar_id FROM ${sql(subscriptionsTable)}
          WHERE namespace = ${tablePrefix} AND calendar_id = ${calendarId}`;

        assert.lengthOf(rows, 0);
      }),
    );

    it.effect("omits configured and redirected feed addresses from exported metadata", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const calendarId = SecureRandom.uuidV4Unsafe();
        const params = { calendarId };
        const configured = "https://source.example.test/hidden-source/feed.ics/?view=public";
        const effective = "https://cdn.example.test/hidden-target/feed.ics?view=public";
        fake.replies.set(configured, { kind: "redirect", location: effective });
        fake.replies.set(effective, {
          kind: "snapshot",
          etag: '"metadata"',
          body: ics(
            `SOURCE:${effective}`,
            "URL:webcal://source.example.test/hidden-source/feed.ics?view=public",
            `X-FROM;X-SECRET="${configured}";X-KEEP=yes:Keep this property`,
            'X-WR-CALNAME;X-ADDRESS="https://CDN.example.test:443/hidden-target/feed.ics/?view=public":Name',
            "BEGIN:VJOURNAL",
            "X-NOTE:Keep this component",
            `X-FEED:Fetched from ${effective}`,
            "END:VJOURNAL",
            vevent(
              "private-metadata",
              "Visible event",
              `X-ORIGIN:Fetched from ${configured}`,
              "BEGIN:VALARM",
              `X-FEED:${effective}`,
              "X-NOTE:Keep this alarm",
              "END:VALARM",
            ),
          ),
        });

        const created = yield* client.calendars.create({
          payload: {
            value: calendar({ id: calendarId }),
            source: "ics",
            ownerId: null,
            url: configured,
          },
        });

        const listed = yield* client.calendars.list();
        const exported = (yield* client.calendars.exportIcs({ params })).replace(/\r?\n[ \t]/g, "");
        const event = yield* client.events.get({ params: { ...params, uid: "private-metadata" } });
        yield* client.calendars.remove({ params, query: { version: created.version } });

        for (const output of [
          JSON.stringify(created),
          JSON.stringify(listed),
          JSON.stringify(event),
          exported,
        ]) {
          assert.notMatch(output, /hidden-source|hidden-target/);
        }

        assert.include(exported, "X-FROM;X-KEEP=yes:Keep this property");
        assert.include(exported, "X-NOTE:Keep this component");
        assert.include(exported, "X-NOTE:Keep this alarm");
      }),
    );

    it.effect("rejects direct private feeds and public redirects to private feeds with 422", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const privateUrl = "http://127.0.0.1/private-destination.ics";
        const publicUrl = "https://public.example.test/private-origin.ics";
        fake.replies.set(publicUrl, { kind: "redirect", location: privateUrl });
        fake.replies.set(privateUrl, { kind: "snapshot", body: ics(), etag: '"unexpected"' });
        const first = fake.requests.length;

        for (const url of [privateUrl, publicUrl]) {
          const calendarId = SecureRandom.uuidV4Unsafe();

          const result = yield* client.calendars.create({
            payload: { value: calendar({ id: calendarId }), source: "ics", ownerId: null, url },
            responseMode: "response-only",
          });

          assert.equal(result.status, 422);
          const body = yield* result.text;
          assert.include(body, "Feed destination is on a blocked network");
          assert.notMatch(body, /private-destination|private-origin|127\.0\.0\.1/);
          assert.instanceOf(
            yield* client.calendars.get({ params: { calendarId } }).pipe(Effect.flip),
            NotFound,
          );
        }

        assert.deepEqual(
          fake.requests.slice(first).map(({ url }) => url),
          [publicUrl],
        );
      }),
    );

    it.effect("keeps unrelated requests moving while serializing refreshes of one calendar", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const a = "https://calendar.example.test/slow.ics";
        const b = "https://calendar.example.test/fast.ics";

        const subscribe = (url: string) => {
          fake.replies.set(url, { kind: "snapshot", body: ics(), etag: '"1"' });

          return client.calendars.create({
            payload: {
              value: calendar({ id: SecureRandom.uuidV4Unsafe() }),
              source: "ics",
              ownerId: null,
              url,
              enabled: false,
            },
          });
        };

        const slow = yield* subscribe(a);
        const fast = yield* subscribe(b);

        const local = yield* client.calendars.create({
          payload: {
            value: calendar({ id: SecureRandom.uuidV4Unsafe() }),
            source: "local",
            ownerId: null,
          },
        });

        const arrived = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();
        const start = fake.requests.length;
        yield* Effect.addFinalizer(() => Deferred.succeed(release, undefined));
        fake.replies.set(a, {
          kind: "snapshot",
          body: ics(vevent("slow", "Updated slow feed")),
          etag: '"2"',
          ready: Deferred.succeed(arrived, undefined).pipe(Effect.andThen(Deferred.await(release))),
        });

        const slowParams = { calendarId: slow.value.id };
        const refreshSlow = client.calendars.refresh({ params: slowParams });
        const first = yield* Effect.forkChild(refreshSlow);
        yield* Deferred.await(arrived);
        const second = yield* Effect.forkChild(refreshSlow, { startImmediately: true });
        const fastParams = { calendarId: fast.value.id };

        yield* TestClock.withLive(
          Effect.all(
            [
              client.calendars.refresh({ params: fastParams }),
              client.calendars.remove({
                params: { calendarId: local.value.id },
                query: { version: local.version },
              }),
            ],
            { concurrency: "unbounded" },
          ).pipe(Effect.timeout("2 seconds")),
        );

        assert.deepEqual(
          fake.requests
            .slice(start)
            .filter(({ url }) => url === a)
            .map(({ etag }) => etag),
          ['"1"'],
        );
        yield* Deferred.succeed(release, undefined);
        const [refreshed, rechecked] = yield* Effect.all([Fiber.join(first), Fiber.join(second)]);
        assert.equal(rechecked.version, refreshed.version);
        assert.deepEqual(
          fake.requests
            .slice(start)
            .filter(({ url }) => url === a)
            .map(({ etag }) => etag),
          ['"1"', '"2"'],
        );
        yield* client.calendars.remove({
          params: slowParams,
          query: { version: rechecked.version },
        });
        yield* client.calendars.remove({ params: fastParams, query: { version: fast.version } });
      }),
    );

    it.effect("reads each calendar and its owner together in one SQL statement", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const calendarId = SecureRandom.uuidV4Unsafe();
        const params = { calendarId };

        const member = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Owner", colour: "purple" },
        });

        const initial = yield* client.calendars.create({
          payload: { value: calendar({ id: calendarId }), source: "local", ownerId: null },
        });

        const current = yield* client.calendars.update({
          params,
          payload: {
            ...initial,
            value: { ...initial.value, name: "Renamed" },
            ownerId: member.id,
            source: "caldav",
          },
        });

        statements.length = 0;
        assert.deepEqual(yield* client.calendars.get({ params }), current);
        assert.lengthOf(statements, 1);
        assert.match(statements[0] ?? "", /LEFT JOIN "fridgedoor_calendar_owners"/);

        statements.length = 0;
        assert.deepInclude(yield* client.calendars.list(), current);
        assert.lengthOf(statements, 1);
        assert.match(statements[0] ?? "", /LEFT JOIN "fridgedoor_calendar_owners"/);

        yield* client.calendars.remove({ params, query: { version: current.version } });
        yield* client.members.remove({
          params: { memberId: member.id },
          query: { version: member.version },
        });
      }),
    );

    it.effect("rejects occurrence filters with more than 200 calendar or member IDs", () =>
      Effect.gen(function* () {
        const http = yield* HttpClient.HttpClient;
        const ids = Array.from({ length: 201 }, (_, index) => String(index));

        for (const filter of ["calendars", "members"]) {
          const request = HttpClientRequest.get("/api/occurrences", {
            urlParams: { ...occurrenceRange, [filter]: ids },
          });

          const response = yield* http.execute(request);
          assert.strictEqual(response.status, 400);

          const atLimit = HttpClientRequest.setUrlParams(request, {
            ...occurrenceRange,
            [filter]: ids.slice(0, 200),
          });

          assert.strictEqual((yield* http.execute(atLimit)).status, 200);
        }
      }),
    );

    it.effect("expands occurrences for a member who owns 34,000 calendars", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const { calendars } = yield* calendarTables({ tablePrefix });

        const member = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Owner", colour: "purple" },
        });

        const prefix = member.id + "-";
        const calendarId = prefix + "34000";
        const template = JSON.stringify(calendar({ id: "CALENDAR_ID" }));

        yield* sql.withTransaction(
          Effect.gen(function* () {
            yield* sql`
            WITH RECURSIVE ids(id) AS (
              SELECT 1 UNION ALL SELECT id + 1 FROM ids WHERE id < 34000
            )
            INSERT INTO ${sql(calendars)} (id, data, version)
            SELECT ${prefix} || CAST(id AS TEXT),
              REPLACE(${template}, 'CALENDAR_ID', ${prefix} || CAST(id AS TEXT)), 'initial'
            FROM ids
          `;
            yield* sql`
            INSERT INTO ${sql(ownersTable)} (namespace, calendar_id, member_id, source)
            SELECT ${tablePrefix}, id, ${member.id}, 'local' FROM ${sql(calendars)}
            WHERE id LIKE ${prefix + "%"}
          `;
          }),
        );

        yield* Effect.gen(function* () {
          const master = event({ calendarId });
          yield* client.events.create({
            params: { calendarId },
            payload: { event: master, overrides: [] },
          });
          const query = { ...occurrenceRange, members: [member.id] };
          const found = yield* client.events.occurrences({ query });
          assert.deepEqual(
            found.map(({ event }) => event.calendarId),
            [calendarId],
          );
          assert.deepEqual(
            yield* client.events.occurrences({ query: { ...query, calendars: ["missing"] } }),
            [],
          );
        }).pipe(
          Effect.ensuring(
            sql
              .withTransaction(
                Effect.gen(function* () {
                  yield* sql`DELETE FROM ${sql(ownersTable)} WHERE namespace = ${tablePrefix} AND member_id = ${member.id}`;
                  yield* sql`DELETE FROM ${sql(calendars)} WHERE id LIKE ${prefix + "%"}`;
                }),
              )
              .pipe(Effect.orDie),
          ),
        );

        yield* client.members.remove({
          params: { memberId: member.id },
          query: { version: member.version },
        });
      }),
    );

    it.effect(
      "limits fixed-length and chunked ICS uploads by bytes before parsing or checking the version",
      () =>
        Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);
          const http = yield* HttpClient.HttpClient;
          const calendarId = SecureRandom.uuidV4Unsafe();
          const params = { calendarId };

          const created = yield* client.calendars.create({
            payload: { value: calendar({ id: calendarId }), source: "local", ownerId: null },
          });

          const oversized = "é".repeat(uploadLimit / 2 + 1);
          const stale = { version: "stale" };

          const fixed = yield* client.calendars
            .importIcs({
              params,
              query: stale,
              payload: oversized,
            })
            .pipe(Effect.flip);

          assert.instanceOf(fixed, IcsUploadTooLarge);
          assert.strictEqual(fixed.limit, uploadLimit);

          const encoder = new TextEncoder();

          const chunks = Stream.make(
            encoder.encode(oversized.slice(0, 400)),
            encoder.encode(oversized.slice(400)),
          );

          const chunked = HttpClientRequest.post(`/api/calendars/${calendarId}/import`, {
            urlParams: stale,
          }).pipe(
            HttpClientRequest.bodyStream(chunks, { contentType: "text/calendar; charset=utf-8" }),
          );

          const response = yield* http.execute(chunked);
          assert.strictEqual(response.status, 413);
          const error = yield* Schema.decodeUnknownEffect(IcsUploadTooLarge)(yield* response.json);
          assert.strictEqual(error.limit, uploadLimit);
          assert.deepEqual(yield* client.calendars.get({ params }), created);

          const head =
            "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:small-upload\r\nDTSTART:20260101T090000Z\r\nSUMMARY:";

          const tail = "\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
          const payload = head + "x".repeat(uploadLimit - head.length - tail.length - 1) + tail;
          assert.strictEqual(encoder.encode(payload).byteLength, uploadLimit - 1);

          const imported = yield* client.calendars.importIcs({
            params,
            query: { version: created.version },
            payload,
          });

          assert.strictEqual(imported.imported, 1);
          yield* client.calendars.remove({ params, query: { version: imported.version } });
        }),
    );

    it.effect(
      "maps invalid preserved ICS writes to 400 and malformed stored feeds to a typed 500",
      () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const client = yield* HttpApiClient.make(FridgedoorApi);
          const { calendars } = yield* calendarTables({ tablePrefix });
          const calendarId = SecureRandom.uuidV4Unsafe();
          const params = { calendarId };
          const value = calendar({ id: calendarId });
          const payload = { value, source: "local" as const, ownerId: null };
          const invalid = { ...value, extra: { components: ["garbage"] } };

          assert.instanceOf(
            yield* client.calendars
              .create({ payload: { ...payload, value: invalid } })
              .pipe(Effect.flip),
            InvalidCalendarRequest,
          );
          const created = yield* client.calendars.create({ payload });
          assert.include(yield* client.calendars.exportIcs({ params }), "BEGIN:VCALENDAR");
          yield* sql`UPDATE ${sql(calendars)} SET data = ${JSON.stringify(invalid)} WHERE id = ${calendarId}`;
          assert.instanceOf(
            yield* client.calendars.exportIcs({ params }).pipe(Effect.flip),
            CalendarFeedUnavailable,
          );
          yield* client.calendars.remove({ params, query: { version: created.version } });
        }),
    );

    it.effect("serves overrides and all edit scopes with optimistic versions", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const calendarId = SecureRandom.uuidV4Unsafe();

        const { id: ownerId, version: memberVersion } = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Morgan", colour: "purple" },
        });

        yield* client.calendars.create({
          payload: { value: calendar({ id: calendarId }), source: "local", ownerId },
        });

        const master = event({
          calendarId,
          uid: "daily/test@home",
          rrule: { freq: "DAILY", count: 4 },
        });

        const params = { calendarId, uid: master.uid };

        const created = yield* client.events.create({
          params: { calendarId },
          payload: { event: master, overrides: [] },
        });

        assert.deepEqual(yield* client.events.get({ params }), created);

        const replaced = yield* client.events.update({
          params,
          payload: {
            value: { event: { ...master, description: "Replacement" }, overrides: [] },
            version: created.version,
          },
        });

        const staleRequest = { params, payload: created };
        assert.strictEqual(
          (yield* client.events.update({ ...staleRequest, responseMode: "response-only" })).status,
          409,
        );
        assert.instanceOf(yield* client.events.update(staleRequest).pipe(Effect.flip), Conflict);

        const timeZone = "UTC";
        const dayTwo = utc("2026-01-02T09:00:00Z");

        const [edited] = yield* client.events.edit({
          params,
          payload: {
            version: replaced.version,
            timeZone,
            edit: { scope: "this", recurrenceId: dayTwo, patch: { title: "Override" } },
          },
        });

        assert.isDefined(edited);

        const query = {
          from: "2026-01-01T00:00:00Z",
          to: "2026-01-05T00:00:00Z",
          timeZone,
          calendars: [calendarId, "other"],
          members: [ownerId],
        };

        const occurrences = yield* client.events.occurrences({ query });
        assert.lengthOf(occurrences, 4);
        assert.strictEqual(occurrences[1]?.event.title, "Override");
        assert.isTrue(occurrences[1]?.overridden);
        assert.deepEqual(
          yield* client.events.occurrences({ query: { ...query, members: ["missing"] } }),
          [],
        );
        assert.strictEqual(
          (yield* client.events.occurrences({
            query: { ...query, from: "invalid" },
            responseMode: "response-only",
          })).status,
          400,
        );

        const [old, following] = yield* client.events.edit({
          params,
          payload: {
            version: edited.version,
            timeZone,
            edit: {
              scope: "following",
              recurrenceId: utc("2026-01-03T09:00:00Z"),
              patch: { title: "Split" },
              newUid: "following",
            },
          },
        });

        assert.isDefined(old);
        assert.isDefined(following);
        assert.strictEqual(following.value.event.uid, "following");
        assert.strictEqual(
          (yield* client.events.get({ params })).value.event.rrule?.until?.value,
          dayTwo.value,
        );

        const [renamed] = yield* client.events.edit({
          params,
          payload: {
            version: old.version,
            timeZone,
            edit: { scope: "all", patch: { title: "Renamed" } },
          },
        });

        assert.isDefined(renamed);
        assert.strictEqual(renamed.value.overrides[0]?.patch?.title, "Override");

        const [cancelled] = yield* client.events.edit({
          params,
          payload: {
            version: renamed.version,
            timeZone,
            edit: { scope: "this", recurrenceId: dayTwo, patch: null },
          },
        });

        assert.isDefined(cancelled);
        const final = yield* client.events.occurrences({ query });
        assert.deepEqual(
          final.map((item) => item.event.title),
          ["Renamed", "Split", "Split"],
        );
        assert.lengthOf(yield* client.events.list({ params: { calendarId } }), 2);
        yield* client.events.remove({ params, query: { version: cancelled.version } });
        assert.instanceOf(yield* client.events.get({ params }).pipe(Effect.flip), NotFound);

        const current = yield* client.calendars.get({ params: { calendarId } });
        yield* client.calendars.remove({
          params: { calendarId },
          query: { version: current.version },
        });
        yield* client.members.remove({
          params: { memberId: ownerId },
          query: { version: memberVersion },
        });
      }),
    );

    it.effect("imports by UID, exports a text/calendar feed and streams committed changes", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const calendarId = SecureRandom.uuidV4Unsafe();
        const params = { calendarId };

        const initial = yield* client.calendars.create({
          payload: { value: calendar({ id: calendarId }), source: "local", ownerId: null },
        });

        const payload = [
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "PRODID:-//Test//EN",
          "BEGIN:VEVENT",
          "UID:import@example",
          "DTSTAMP:20260101T000000Z",
          "DTSTART:20260102T090000Z",
          "SUMMARY:From ICS",
          "RRULE:FREQ=DAILY;COUNT=2",
          "END:VEVENT",
          "BEGIN:VEVENT",
          "UID:import@example",
          "DTSTAMP:20260101T000000Z",
          "RECURRENCE-ID:20260103T090000Z",
          "DTSTART:20260103T110000Z",
          "SUMMARY:Moved in ICS",
          "END:VEVENT",
          "END:VCALENDAR",
          "",
        ].join("\r\n");

        const stream = yield* client.events.changes();

        const changes = yield* stream.pipe(
          Stream.tap((change) =>
            change === "ready"
              ? client.calendars.importIcs({ params, query: { version: initial.version }, payload })
              : Effect.void,
          ),
          Stream.take(2),
          Stream.runCollect,
        );

        assert.deepEqual(changes, ["ready", "changed"]);
        const first = yield* client.events.get({ params: { calendarId, uid: "import@example" } });

        const current = yield* client.calendars.get({ params });

        const imported = yield* client.calendars.importIcs({
          params,
          query: { version: current.version },
          payload: payload.replace("From ICS", "Revised"),
        });

        assert.strictEqual(imported.imported, 1);
        assert.notEqual(imported.version, current.version);
        const [stored] = yield* client.events.list({ params });
        assert.notEqual(stored?.version, first.version);

        const [ics, response] = yield* client.calendars.exportIcs({
          params,
          responseMode: "decoded-and-response",
        });

        assert.match(response.headers["content-type"] ?? "", /^text\/calendar/);
        const document = yield* Effect.fromResult(parse(ics));
        assert.deepEqual(
          document.events.map((item) => [item.uid, item.title]),
          [["import@example", "Revised"]],
        );
        assert.strictEqual(document.overrides[0]?.override.patch?.title, "Moved in ICS");
        assert.deepEqual(document.overrides[0]?.override.patch?.start, utc("2026-01-03T11:00:00Z"));
        yield* client.calendars.remove({ params, query: { version: imported.version } });
      }),
    );
  });
});
