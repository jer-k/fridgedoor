import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, layer } from "@effect/vitest";
import { parse } from "@fridgedoor/calendar/ics";
import { calendar, event, utc } from "@fridgedoor/calendar/testing";
import { FridgedoorApi } from "@fridgedoor/domain/Api";
import { Conflict, NotFound } from "@fridgedoor/domain/Calendar";
import type { DatabaseDialect } from "@fridgedoor/domain/Health";
import { Effect, Layer, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { ApiLive } from "../src/Api.ts";
import { layerUrl } from "../src/Database.ts";

const TestServer = (url: string) =>
  HttpRouter.serve(ApiLive, { disableListenLog: true, disableLogger: true }).pipe(
    Layer.provide(layerUrl(url)),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );

// Server tests run against every database we support. Postgres joins when
// TEST_DATABASE_URL is set, e.g. against `docker compose up -d postgres`.
const pgUrl = process.env["TEST_DATABASE_URL"];

const databases: ReadonlyArray<{ dialect: DatabaseDialect; url: string }> = [
  { dialect: "sqlite", url: ":memory:" },
  ...(pgUrl === undefined ? [] : [{ dialect: "pg" as const, url: pgUrl }]),
];

describe.each(databases)("$dialect", ({ dialect, url }) => {
  layer(TestServer(url))((it) => {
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
          payload: { ...created, value: { ...created.value, name: "Shared" }, source: "ics" },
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
          payload: { value: calendar({ id: calendarId }), source: "ics", ownerId: null },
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
