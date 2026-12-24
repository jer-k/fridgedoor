import { StoredCalendar } from "@fridgedoor/domain/calendar";
import type { IcsFeedAlias } from "@fridgedoor/domain/ics-feed-aliases";
import type { Member } from "@fridgedoor/domain/members";
import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Effect, Layer, Predicate, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown));

export const conflict = () =>
  Response.json(Schema.encodeSync(Schema.toCodecJson(Conflict))(new Conflict({ id: "taken" })), {
    status: 409,
  });

export const unavailable = () =>
  Response.json(
    Schema.encodeSync(Schema.toCodecJson(DatabaseUnavailable))(new DatabaseUnavailable()),
    { status: 503 },
  );

/** What the fake household holds, and the writes it was sent. */
interface CalendarHousehold {
  calendars: ReadonlyArray<typeof StoredCalendar.Type>;
  members: ReadonlyArray<typeof Member.Type>;
  aliases: ReadonlyArray<typeof IcsFeedAlias.Type>;
  calendarsFail: boolean;
  readonly writes: Array<{ readonly path: string; readonly body: unknown }>;
  readonly answer: (...next: Array<() => Effect.Effect<Response>>) => void;
}

/**
 * A household behind HTTP. Tests change what it holds between steps, and
 * answer each write, in order, with `answer`.
 */
export function calendarServer() {
  const answers: Array<() => Effect.Effect<Response>> = [];

  const server: CalendarHousehold = {
    calendars: [],
    members: [],
    aliases: [],
    calendarsFail: false,
    writes: [],
    answer: (...next) => {
      answers.push(...next);
    },
  };

  const read = (path: string) => {
    if (path === "/api/calendars")
      return server.calendarsFail
        ? unavailable()
        : Response.json(
            Schema.encodeSync(Schema.toCodecJson(Schema.Array(StoredCalendar)))(server.calendars),
          );

    if (path === "/api/members") return Response.json(server.members);

    if (path === "/api/ics-feed-aliases") return Response.json(server.aliases);

    throw new Error(`Unexpected read of ${path}`);
  };

  const client = HttpClient.make((request, url) =>
    Effect.gen(function* () {
      if (request.method === "GET") return HttpClientResponse.fromWeb(request, read(url.pathname));

      const body = Predicate.isTagged(request.body, "Uint8Array")
        ? decode(new TextDecoder().decode(request.body.body))
        : undefined;

      server.writes.push({ path: `${request.method} ${url.pathname}`, body });
      const answer = answers.shift();

      if (answer === undefined) throw new Error(`Unexpected write to ${url.pathname}`);

      return HttpClientResponse.fromWeb(request, yield* answer());
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  return Object.assign(server, { layer: Layer.succeed(HttpClient.HttpClient, client) });
}
