import { expect, it } from "@effect/vitest";
import { UtcValue, type Occurrence } from "@fridgedoor/calendar/model";
import { InvalidCalendarRequest, StoredCalendar } from "@fridgedoor/domain/calendar";
import { Effect, Layer, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Query } from "effect/ui";
import { CalendarReadFailed } from "#calendars/queries/calendar-read-failed";
import { ListCalendars } from "#calendars/queries/list-calendars";
import { ListEventOccurrences } from "#calendars/queries/list-event-occurrences";
import { CalendarApi } from "#api/services/api";

const range = {
  from: "2026-11-01T07:00:00Z",
  to: "2026-11-02T08:00:00Z",
  timeZone: "America/Los_Angeles",
};

const calendar = StoredCalendar.make({
  value: { id: "family", name: "Family", colour: "#5682ce", timeZone: range.timeZone },
  ownerId: "alex & sam",
  source: "local",
  version: "revision-1",
});

const start = UtcValue.make({ value: "2026-11-01T18:00:00Z" });

const end = UtcValue.make({ value: "2026-11-01T19:00:00Z" });

const occurrence: Occurrence = {
  id: "swim:2026-11-01T18:00:00Z",
  uid: "swim",
  recurrenceId: start,
  overridden: false,
  event: { uid: "swim", calendarId: calendar.value.id, title: "Swim practice", start, end },
  start,
  end,
  startInstant: start.value,
  endInstant: end.value,
};

function calendarQueries(respond: (url: URL) => Response) {
  const http = HttpClient.make((request, url) =>
    Effect.sync(() => {
      expect(request.method).toBe("GET");

      return HttpClientResponse.fromWeb(request, respond(url));
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  const api = CalendarApi.layer.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, http)));

  return Layer.mergeAll(ListCalendars.layer, ListEventOccurrences.layer).pipe(
    Layer.provide(api),
    Layer.merge(Query.layer()),
  );
}

it.effect("loads calendar metadata and shares the cached list", () => {
  const paths: string[] = [];

  const layer = calendarQueries((url) => {
    paths.push(url.pathname + url.search);

    return Response.json([calendar]);
  });

  return Effect.gen(function* () {
    expect(yield* ListCalendars.get({})).toEqual([calendar]);
    expect(yield* ListCalendars.get({})).toEqual([calendar]);
    expect(paths).toEqual(["/api/calendars"]);
  }).pipe(Effect.provide(layer));
});

it.effect("loads occurrences with the requested range, read zone and both ID filters", () => {
  const layer = calendarQueries((url) => {
    expect(url.pathname).toBe("/api/occurrences");
    expect(url.searchParams.get("from")).toBe(range.from);
    expect(url.searchParams.get("to")).toBe(range.to);
    expect(url.searchParams.get("timeZone")).toBe(range.timeZone);
    expect(url.searchParams.getAll("calendars")).toEqual(["family", "school+clubs"]);
    expect(url.searchParams.getAll("members")).toEqual(["alex & sam", "casey"]);

    return Response.json([occurrence]);
  });

  return Effect.gen(function* () {
    const result = yield* ListEventOccurrences.get({
      ...range,
      calendars: ["family", "school+clubs"],
      members: ["alex & sam", "casey"],
    });

    expect(result).toEqual([occurrence]);
  }).pipe(Effect.provide(layer));
});

it.effect("caches each combination of range, read zone and filters independently", () => {
  const requests: URL[] = [];

  const layer = calendarQueries((url) => {
    requests.push(url);

    return Response.json([]);
  });

  return Effect.gen(function* () {
    const selection = { ...range, calendars: ["family"], members: ["casey"] };

    const changes = [
      { from: "2026-10-31T07:00:00Z" },
      { to: "2026-11-03T08:00:00Z" },
      { timeZone: "UTC" },
      { calendars: ["school"] },
      { members: ["alex & sam"] },
    ];

    yield* ListEventOccurrences.get(selection);

    for (const change of changes) yield* ListEventOccurrences.get({ ...selection, ...change });

    yield* ListEventOccurrences.get({ ...range, calendars: ["family"], members: ["casey"] });
    expect(requests).toHaveLength(1 + changes.length);
    expect(new Set(requests.map((url) => url.search)).size).toBe(requests.length);
  }).pipe(Effect.provide(layer));
});

it.effect("returns empty results and keeps empty selections from widening the read", () => {
  const paths: string[] = [];

  const layer = calendarQueries((url) => {
    paths.push(url.pathname);
    expect(url.searchParams.has("calendars")).toBe(false);
    expect(url.searchParams.has("members")).toBe(false);

    return Response.json([]);
  });

  return Effect.gen(function* () {
    expect(yield* ListCalendars.get({})).toEqual([]);
    expect(yield* ListEventOccurrences.get(range)).toEqual([]);
    expect(yield* ListEventOccurrences.get({ ...range, calendars: [] })).toEqual([]);
    expect(yield* ListEventOccurrences.get({ ...range, members: [] })).toEqual([]);
    expect(paths).toEqual(["/api/calendars", "/api/occurrences"]);
  }).pipe(Effect.provide(layer));
});

it.effect("maps HTTP and calendar API errors without exposing response details", () => {
  const invalidRange = Schema.encodeSync(Schema.toCodecJson(InvalidCalendarRequest))(
    new InvalidCalendarRequest({ message: "Private calendar diagnostic" }),
  );

  const layer = calendarQueries((url) =>
    url.pathname === "/api/calendars"
      ? new Response("Private calendar source", { status: 500 })
      : Response.json(invalidRange, { status: 400 }),
  );

  return Effect.gen(function* () {
    const calendars = yield* ListCalendars.get({}).pipe(Effect.flip);
    const occurrences = yield* ListEventOccurrences.get(range).pipe(Effect.flip);
    const encode = Schema.encodeSync(CalendarReadFailed);

    expect(encode(calendars)).toEqual(encode(new CalendarReadFailed()));
    expect(encode(occurrences)).toEqual(encode(new CalendarReadFailed({ permanent: true })));
  }).pipe(Effect.provide(layer));
});
