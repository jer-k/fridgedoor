import { Effect, Layer } from "effect";
import { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";

export const googleUrl =
  "https://calendar.google.test/calendar/ical/ada%40example.test/private-synthetic/basic.ics";

export const icloudUrl = "webcal://p01-caldav.icloud.test/published/2/synthetic";

export const lastModified = "Thu, 01 Jan 2026 00:00:00 GMT";

export const ics = (...events: ReadonlyArray<string>) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Test//EN", ...events, "END:VCALENDAR", ""].join(
    "\r\n",
  );

export const vevent = (uid: string, title: string, ...properties: ReadonlyArray<string>) =>
  [
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `SUMMARY:${title}`,
    "DTSTART:20260101T090000Z",
    "DTSTAMP:20260101T000000Z",
    ...properties,
    "END:VEVENT",
  ].join("\r\n");

type FeedReply =
  | {
      readonly kind: "snapshot";
      readonly body: string;
      readonly etag: string;
      readonly ready?: Effect.Effect<void>;
    }
  | { readonly kind: "status"; readonly status: number }
  | { readonly kind: "redirect"; readonly location: string }
  | { readonly kind: "network" | "hang" | "hangBody" | "oversized" | "oversizedHeader" };

interface FeedRequest {
  readonly url: string;
  readonly etag: string | undefined;
  readonly lastModified: string | undefined;
  readonly signal: AbortSignal;
}

export const makeFakeFeed = (onRequest?: (request: FeedRequest) => void) => {
  const requests: FeedRequest[] = [];
  const replies = new Map<string, FeedReply>();

  const client = HttpClient.make((request, url, signal) =>
    Effect.gen(function* () {
      const etag = request.headers["if-none-match"];
      const modifiedSince = request.headers["if-modified-since"];
      const reply = replies.get(url.href) ?? { kind: "status", status: 404 };

      const respond = (body: BodyInit | null, init: ResponseInit) =>
        HttpClientResponse.fromWeb(request, new Response(body, init));

      const sent = { url: url.href, etag, lastModified: modifiedSince, signal };
      requests.push(sent);
      onRequest?.(sent);

      switch (reply.kind) {
        case "snapshot": {
          yield* reply.ready ?? Effect.void;

          const headers = { etag: reply.etag, "last-modified": lastModified };
          const matches = etag === undefined ? modifiedSince === lastModified : etag === reply.etag;

          return matches
            ? respond(null, { status: 304, headers })
            : respond(reply.body, { headers });
        }

        case "status":
          return respond(null, { status: reply.status });
        case "redirect":
          return respond(null, { status: 302, headers: { location: reply.location } });
        case "network":
          return yield* new HttpClientError.HttpClientError({
            reason: new HttpClientError.TransportError({ request, cause: "Fake network error" }),
          });
        case "hang":
          return yield* Effect.never;
        case "hangBody":
          return respond(new ReadableStream<Uint8Array>(), {});
        case "oversized": {
          const chunk = new TextEncoder().encode("é".repeat(300));

          const body = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(chunk);
              controller.enqueue(chunk);
              controller.close();
            },
          });

          return respond(body, {});
        }

        case "oversizedHeader":
          return respond(null, { headers: { "content-length": "1025" } });
      }
    }),
  );

  return { requests, replies, layer: Layer.succeed(HttpClient.HttpClient, client) };
};
