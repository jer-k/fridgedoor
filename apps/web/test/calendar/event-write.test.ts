import { expect, it } from "@effect/vitest";
import { DateValue } from "@fridgedoor/calendar/model";
import { Conflict, StoredCalendar, StoredEvent } from "@fridgedoor/domain/calendar";
import { Effect, Layer, Predicate, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { SaveLocalEvent } from "../../src/calendar/event-editor.ts";
import { Api } from "../../src/services/api.ts";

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

  const api = Api.layer.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, http)));

  return SaveLocalEvent.layer.pipe(Layer.provide(api));
}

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
