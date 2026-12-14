import { expect, it } from "@effect/vitest";
import { DateValue } from "@fridgedoor/calendar/model";
import { isAppEventUid, StoredCalendar, StoredEvent } from "@fridgedoor/domain/calendar";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import { Effect, Layer, Predicate, Result, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { newEventDraft } from "../../src/calendar/event-draft.ts";
import {
  RemoveLocalEvent,
  SaveLocalEvent,
  SaveRepeatingEvent,
} from "../../src/calendar/event-editor.ts";
import { CalendarApi } from "../../src/services/api.ts";

const calendar = StoredCalendar.make({
  value: { id: "family", name: "Family", colour: "#27634c", timeZone: "UTC" },
  source: "local",
  ownerId: null,
  version: "calendar-v1",
});

const saved = StoredEvent.make({
  value: {
    event: {
      calendarId: "family",
      uid: "supper",
      title: "Supper",
      start: DateValue.make({ value: "2026-12-12" }),
      location: "Community room",
    },
    overrides: [],
  },
  version: "event-v1",
});

const update = { event: { ...saved.value.event, title: "Shared supper" }, version: saved.version };

const repeat = {
  ...saved.value.event,
  uid: "fridgedoor-abcd1234-1234-4abc-9abc-123456789abc",
  rrule: { freq: "WEEKLY" },
} as const;

const calendarUrl = "/api/calendars/family";

const eventUrl = `${calendarUrl}/events/supper`;

function writeLayer(
  respond: (request: HttpClientRequest.HttpClientRequest, path: string) => Response,
) {
  const http = HttpClient.make((request, url) =>
    Effect.sync(() => HttpClientResponse.fromWeb(request, respond(request, url.pathname))),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  const api = CalendarApi.layer.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, http)));

  return Layer.mergeAll(
    SaveLocalEvent.layer,
    SaveRepeatingEvent.layer,
    RemoveLocalEvent.layer,
  ).pipe(Layer.provide(api));
}

it.effect("reconciles an unknown one-off deletion with a read of the same UID", () => {
  const calls: Array<string> = [];
  const missing = Schema.encodeSync(Schema.toCodecJson(NotFound))(new NotFound({ id: "supper" }));

  const layer = writeLayer((request, path) => {
    calls.push(`${request.method} ${path}`);

    return request.method === "POST"
      ? new Response(null, { status: 502 })
      : Response.json(missing, { status: 404 });
  });

  return Effect.gen(function* () {
    yield* RemoveLocalEvent.make({
      calendarId: "family",
      uid: "supper",
      payload: { scope: "one-off", version: saved.version },
    }).effect;
    expect(calls).toEqual([`POST ${eventUrl}/remove`, `GET ${eventUrl}`]);
  }).pipe(Effect.provide(layer));
});

it.effect("reconciles an unknown cancellation by the exact original key", () => {
  const recurrenceId = DateValue.make({ value: "2026-12-19" });
  const other = DateValue.make({ value: "2026-12-26" });

  const remove = RemoveLocalEvent.make({
    calendarId: "family",
    uid: repeat.uid,
    payload: { scope: "occurrence", version: saved.version, recurrenceId },
  });

  return Effect.gen(function* () {
    for (const id of [recurrenceId, other]) {
      const layer = writeLayer((request) =>
        request.method === "POST"
          ? new Response(null, { status: 502 })
          : Response.json({
              value: { event: repeat, overrides: [{ recurrenceId: id, cancelled: true }] },
              version: "event-v2",
            }),
      );

      const result = yield* Effect.result(remove.effect).pipe(Effect.provide(layer));
      expect(result).toEqual(
        id === recurrenceId ? Result.succeed(undefined) : Result.fail("conflict"),
      );
    }
  });
});

it.effect("submits the pinned version and reports a conflict if a concurrent write wins", () => {
  const calls: Array<string> = [];
  const conflict = Schema.encodeSync(Schema.toCodecJson(Conflict))(new Conflict({ id: "supper" }));

  const layer = writeLayer((request, path) => {
    calls.push(`${request.method} ${path}`);

    if (request.method === "GET") {
      return Response.json(path === calendarUrl ? calendar : saved);
    }

    const body: unknown = Predicate.isTagged("Uint8Array")(request.body)
      ? JSON.parse(new TextDecoder().decode(request.body.body))
      : null;

    expect(body).toEqual({ value: { ...saved.value, event: update.event }, version: "event-v1" });

    return Response.json(conflict, { status: 409 });
  });

  return Effect.gen(function* () {
    expect(yield* Effect.flip(SaveLocalEvent.make(update).effect)).toBe("conflict");
    expect(calls).toEqual([`GET ${calendarUrl}`, `GET ${eventUrl}`, `PUT ${eventUrl}`]);
  }).pipe(Effect.provide(layer));
});

it.effect("refuses both creation and updates against a freshly read non-local calendar", () => {
  const calls: Array<string> = [];

  const layer = writeLayer((request, path) => {
    calls.push(`${request.method} ${path}`);

    return Response.json({ ...calendar, source: "ics" });
  });

  return Effect.gen(function* () {
    expect(yield* Effect.flip(SaveLocalEvent.make({ event: repeat, version: null }).effect)).toBe(
      "read-only",
    );
    expect(yield* Effect.flip(SaveLocalEvent.make(update).effect)).toBe("read-only");
    expect(calls).toEqual([`GET ${calendarUrl}`, `GET ${calendarUrl}`]);
  }).pipe(Effect.provide(layer));
});

it.effect("creates a preset series and refuses versioned writes with a recurrence rule", () => {
  const calls: Array<string> = [];
  const value = { event: repeat, overrides: [] };

  const layer = writeLayer((request, path) => {
    calls.push(`${request.method} ${path}`);

    if (request.method === "GET") return Response.json(calendar);

    const body: unknown = Predicate.isTagged("Uint8Array")(request.body)
      ? JSON.parse(new TextDecoder().decode(request.body.body))
      : null;

    expect(body).toEqual(value);

    return Response.json({ value, version: saved.version }, { status: 201 });
  });

  return Effect.gen(function* () {
    yield* SaveLocalEvent.make({ event: repeat, version: null }).effect;
    expect(
      yield* Effect.flip(SaveLocalEvent.make({ event: repeat, version: saved.version }).effect),
    ).toBe("read-only");
    expect(
      yield* Effect.flip(
        SaveLocalEvent.make({
          event: { ...repeat, rrule: { ...repeat.rrule, count: 3 } },
          version: null,
        }).effect,
      ),
    ).toBe("read-only");
    expect(
      yield* Effect.flip(
        SaveLocalEvent.make({
          event: { ...repeat, dtstamp: "2026-12-12T09:00:00Z" },
          version: null,
        }).effect,
      ),
    ).toBe("read-only");
    expect(calls).toEqual([`GET ${calendarUrl}`, `POST ${calendarUrl}/events`]);
  }).pipe(Effect.provide(layer));
});

it.effect("makes no update for a newer master or a stored series with overrides", () => {
  const calls: Array<string> = [];

  const current = {
    ...saved,
    value: {
      ...saved.value,
      overrides: [{ recurrenceId: saved.value.event.start, cancelled: true }],
    },
  };

  const layer = writeLayer((request, path) => {
    calls.push(`${request.method} ${path}`);

    return Response.json(path === calendarUrl ? calendar : current);
  });

  return Effect.gen(function* () {
    expect(yield* Effect.flip(SaveLocalEvent.make({ ...update, version: "older" }).effect)).toBe(
      "conflict",
    );
    expect(yield* Effect.flip(SaveLocalEvent.make(update).effect)).toBe("read-only");
    expect(calls).toEqual([
      `GET ${calendarUrl}`,
      `GET ${eventUrl}`,
      `GET ${calendarUrl}`,
      `GET ${eventUrl}`,
    ]);
  }).pipe(Effect.provide(layer));
});

const splitAt = DateValue.make({ value: "2026-12-19" });

const movedTo = DateValue.make({ value: "2026-12-21" });

const recurring = StoredEvent.make({
  version: "series-v1",
  value: {
    event: repeat,
    overrides: [
      { recurrenceId: splitAt, cancelled: false, patch: { start: movedTo, title: "Moved supper" } },
    ],
  },
});

const seriesUrl = `${calendarUrl}/events/${repeat.uid}`;

const timeZone = "UTC";

const scopes = ["this", "following", "all"] as const;

function seriesArgs(scope: (typeof scopes)[number]) {
  const startDates = { this: movedTo.value, following: splitAt.value, all: repeat.start.value };

  return {
    uid: repeat.uid,
    version: recurring.version,
    recurrenceId: splitAt,
    scope,
    timeZone,
    draft: {
      ...newEventDraft(startDates[scope], repeat.calendarId),
      title: "New supper",
      location: repeat.location ?? "",
      description: "Bring plates\n\nDinner at six",
      allDay: true,
      repeat: scope === "this" ? null : repeat.rrule.freq,
    },
  };
}

for (const scope of scopes) {
  it.effect(`posts a typed ${scope} edit with the pinned version`, () => {
    const calls: Array<string> = [];

    const layer = writeLayer((request, path) => {
      calls.push(`${request.method} ${path}`);

      if (request.method === "GET")
        return Response.json(path === calendarUrl ? calendar : recurring);

      const body: unknown = Predicate.isTagged("Uint8Array")(request.body)
        ? JSON.parse(new TextDecoder().decode(request.body.body))
        : null;

      const patch = { title: "New supper", description: "Bring plates\n\nDinner at six" };
      const occurrenceEdit = { scope, recurrenceId: splitAt, patch };

      const expected = {
        all: { scope, patch },
        following: { ...occurrenceEdit, newUid: expect.any(String) },
        this: occurrenceEdit,
      }[scope];

      expect(body).toEqual({
        version: recurring.version,
        timeZone,
        edit: expected,
      });

      if (scope === "following") {
        const payload = Schema.decodeUnknownSync(
          Schema.Struct({
            edit: Schema.Struct({ newUid: Schema.String }),
          }),
        )(body);

        expect(isAppEventUid(payload.edit.newUid)).toBe(true);
        expect(payload.edit.newUid).not.toBe(repeat.uid);
      }

      return Response.json([recurring]);
    });

    return Effect.gen(function* () {
      yield* SaveRepeatingEvent.make(seriesArgs(scope)).effect;
      expect(calls).toEqual([`GET ${calendarUrl}`, `GET ${seriesUrl}`, `POST ${seriesUrl}/edit`]);
    }).pipe(Effect.provide(layer));
  });
}

it.effect("refuses fresh revisions, changed zones, and events with unsafe provenance", () => {
  const stamp = "2026-12-12T09:00:00Z";

  const blocked = [
    { event: { ...repeat, dtstamp: stamp }, overrides: [] },
    { event: { ...repeat, provider: { source: "google" } }, overrides: [] },
    { event: { ...repeat, status: "cancelled" }, overrides: [] },
    { event: { ...repeat, rrule: { freq: "WEEKLY", count: 3 } }, overrides: [] },
    { event: { ...repeat, uid: "someone-else" }, overrides: [] },
    { event: { ...repeat, calendarId: "another-calendar" }, overrides: [] },
    { event: repeat, overrides: [{ recurrenceId: splitAt, cancelled: true }] },
    {
      event: repeat,
      overrides: [{ recurrenceId: splitAt, cancelled: true, patch: { dtstamp: stamp } }],
    },
    {
      event: repeat,
      overrides: [
        { recurrenceId: splitAt, cancelled: false, patch: { start: movedTo, dtstamp: stamp } },
      ],
    },
    {
      event: repeat,
      overrides: [
        { recurrenceId: splitAt, cancelled: false, patch: { provider: { source: "caldav" } } },
      ],
    },
  ] as const satisfies ReadonlyArray<typeof recurring.value>;

  const args = seriesArgs("this");

  return Effect.gen(function* () {
    for (const current of blocked) {
      const layer = writeLayer((request, path) => {
        expect(request.method).toBe("GET");

        return Response.json(path === calendarUrl ? calendar : { ...recurring, value: current });
      });

      expect(
        yield* Effect.flip(SaveRepeatingEvent.make(args).effect).pipe(Effect.provide(layer)),
      ).toBe("read-only");
    }

    const layer = writeLayer((request, path) => {
      expect(request.method).toBe("GET");

      return Response.json(path === calendarUrl ? calendar : recurring);
    });

    for (const edit of [
      { ...args, version: "stale" },
      { ...args, timeZone: "America/Los_Angeles" },
    ]) {
      expect(
        yield* Effect.flip(SaveRepeatingEvent.make(edit).effect).pipe(Effect.provide(layer)),
      ).toBe("conflict");
    }

    for (const changed of [
      { ...calendar, source: "ics" },
      { ...calendar, google: { accountId: "linked", calendarId: "upstream" } },
      { ...calendar, value: { ...calendar.value, id: "different-calendar" } },
    ] as const) {
      const layer = writeLayer((request, path) => {
        expect(`${request.method} ${path}`).toBe(`GET ${calendarUrl}`);

        return Response.json(changed);
      });

      expect(
        yield* Effect.flip(SaveRepeatingEvent.make(args).effect).pipe(Effect.provide(layer)),
      ).toBe("read-only");
    }
  });
});
