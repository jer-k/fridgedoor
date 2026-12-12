import { expect, it } from "@effect/vitest";
import {
  Conflict,
  InvalidCalendarRequest,
  NotFound,
  SubscriptionFeedError,
  type StoredCalendar,
} from "@fridgedoor/domain/calendar";
import { Effect, Layer, Schema } from "effect";
import { HttpBody, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import {
  CalendarSettingsMessage as Message,
  RefreshIcsSubscription,
  SaveCalendar,
} from "../../src/calendar/calendar-settings.ts";
import { Api } from "../../src/services/api.ts";

const value = { id: "family", name: "Family", colour: "#27634c", timeZone: "UTC" };

const calendar: typeof StoredCalendar.Type = {
  value,
  source: "local",
  ownerId: "ada",
  version: "latest",
};

const conflict = Schema.encodeSync(Schema.toCodecJson(Conflict))(new Conflict({ id: value.id }));

function writeLayer(respond: (request: HttpClientRequest.HttpClientRequest, url: URL) => Response) {
  const http = HttpClient.make((request, url) =>
    Effect.sync(() => HttpClientResponse.fromWeb(request, respond(request, url))),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  return Layer.mergeAll(SaveCalendar.layer, RefreshIcsSubscription.layer).pipe(
    Layer.provide(Api.layer),
    Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
  );
}

it.effect(
  "confirms a retried creation with the same ID without overwriting different details",
  () => {
    let creates = 0;

    const layer = writeLayer((request, url) => {
      if (request.method === "POST") {
        expect(url.pathname).toBe("/api/calendars");
        expect(request.body).toBeInstanceOf(HttpBody.Uint8Array);

        if (request.body instanceof HttpBody.Uint8Array) {
          expect(JSON.parse(new TextDecoder().decode(request.body.body))).toEqual({
            value,
            source: "local",
            ownerId: "ada",
          });
        }

        creates++;

        return creates === 1
          ? new Response("Private transport diagnostic", { status: 503 })
          : Response.json(conflict, { status: 409 });
      }

      expect(request.method).toBe("GET");
      expect(url.pathname).toBe("/api/calendars/family");

      return Response.json(creates === 2 ? calendar : { ...calendar, ownerId: null });
    });

    return Effect.gen(function* () {
      const save = SaveCalendar.make({ value, source: "local", ownerId: "ada", version: null });

      expect(yield* save.effect).toEqual(Message.FailedSaveCalendar({ issue: "unconfirmed" }));
      expect(yield* save.effect).toEqual(Message.SucceededSaveCalendar());
      expect(yield* save.effect).toEqual(Message.FailedSaveCalendar({ issue: "created" }));
    }).pipe(Effect.provide(layer));
  },
);

it.effect(
  "sends a versioned local owner write and distinguishes a removed member from a conflict",
  () => {
    let updates = 0;

    const layer = writeLayer((request, url) => {
      expect(request.method).toBe("PUT");
      expect(url.pathname).toBe("/api/calendars/family");
      expect(request.body).toBeInstanceOf(HttpBody.Uint8Array);

      if (request.body instanceof HttpBody.Uint8Array) {
        expect(JSON.parse(new TextDecoder().decode(request.body.body))).toEqual({
          value,
          source: "local",
          ownerId: "ada",
          version: "reviewed",
        });
      }

      updates++;

      const missingOwner = Schema.encodeSync(Schema.toCodecJson(NotFound))(
        new NotFound({ id: "ada" }),
      );

      return updates === 1
        ? Response.json(conflict, { status: 409 })
        : Response.json(missingOwner, { status: 404 });
    });

    return Effect.gen(function* () {
      const save = SaveCalendar.make({
        value,
        source: "local",
        ownerId: "ada",
        version: "reviewed",
      });

      expect(yield* save.effect).toEqual(Message.FailedSaveCalendar({ issue: "changed" }));
      expect(yield* save.effect).toEqual(Message.FailedSaveCalendar({ issue: "owner" }));
    }).pipe(Effect.provide(layer));
  },
);

it.effect(
  "distinguishes rejected calendar details from transport failures without relaying server text",
  () => {
    const rejected = Schema.encodeSync(Schema.toCodecJson(InvalidCalendarRequest))(
      new InvalidCalendarRequest({ message: "Private validation detail" }),
    );

    return Effect.gen(function* () {
      const save = SaveCalendar.make({ value, source: "local", ownerId: "ada", version: null });
      expect(yield* save.effect).toEqual(Message.FailedSaveCalendar({ issue: "invalid" }));
    }).pipe(Effect.provide(writeLayer(() => Response.json(rejected, { status: 400 }))));
  },
);

it.effect(
  "refreshes by calendar ID and returns safe outcomes for feed and transport failures",
  () => {
    const failure = Schema.encodeSync(Schema.toCodecJson(SubscriptionFeedError))(
      new SubscriptionFeedError({ message: "https://calendar.example.test/private-feed.ics" }),
    );

    const responses = [
      Response.json(failure, { status: 422 }),
      new Response("Private transport diagnostic", { status: 503 }),
      Response.json({ ...calendar, source: "ics" }),
    ];

    return Effect.gen(function* () {
      const id = value.id;
      const refresh = RefreshIcsSubscription.make({ id });

      for (const outcome of ["feed", "unconfirmed", "synced"] as const) {
        expect(yield* refresh.effect).toEqual(Message.FinishedRefreshSubscription({ id, outcome }));
      }
    }).pipe(
      Effect.provide(
        writeLayer((request, url) => {
          expect(request.method).toBe("POST");
          expect(url.pathname + url.search).toBe("/api/calendars/family/refresh");
          expect(request.body).toBe(HttpBody.empty);

          return responses.shift() ?? new Response(null, { status: 500 });
        }),
      ),
    );
  },
);
