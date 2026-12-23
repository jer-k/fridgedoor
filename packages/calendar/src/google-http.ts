import { Clock, Effect, Predicate, Result, Schema, Stream } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import type { HttpClientRequest } from "effect/http";

/** Transport limits shared by Google OAuth and Calendar requests. Hosts can veto a destination before each request. */
export interface GoogleRequestOptions {
  readonly maxBytes?: number;
  readonly timeoutMs?: number;
  readonly allowDestination?: (url: string) => Effect.Effect<boolean>;
}

/** A Google response status with its parsed JSON body, or null when the body is not JSON. */
export interface GoogleResponse {
  readonly status: number;
  readonly body: Schema.Json;
  readonly retryAfterSeconds: number | undefined;
}

/** Failures that occur before a Google response can be read. */
export type GoogleTransportFailure =
  | "network"
  | "timeout"
  | "tooLarge"
  | "destination"
  | "redirect";

/** The default response size limit of 10 MiB. */
export const defaultGoogleMaxBytes = 10 * 1024 * 1024;

const decodeJson = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Json));

const retryAfter = (value: string | undefined, now: number) => {
  if (value === undefined) return undefined;

  if (/^\d+$/.test(value.trim())) return Number(value.trim());

  const date = Date.parse(value);

  return Number.isNaN(date) ? undefined : Math.max(0, Math.ceil((date - now) / 1000));
};

const transportMessages = {
  network: () => "Could not reach Google",
  timeout: () => "Google request timed out",
  destination: () => "Google endpoint is on a blocked network",
  redirect: () => "Google endpoint returned an unexpected redirect",
  tooLarge: (maxBytes: number) => `Google response exceeds the ${maxBytes}-byte limit`,
};

/**
 * Send one request and read a bounded JSON body. Each response is released when the request finishes.
 * Tracing is disabled so request URLs, which carry sync and page tokens, stay out of spans.
 */
export const sendGoogleRequest = <E>(
  request: HttpClientRequest.HttpClientRequest,
  options: GoogleRequestOptions,
  fail: (kind: GoogleTransportFailure, message: string) => E,
): Effect.Effect<GoogleResponse, E, HttpClient.HttpClient> => {
  const maxBytes = options.maxBytes ?? defaultGoogleMaxBytes;
  const tooLarge = () => fail("tooLarge", transportMessages.tooLarge(maxBytes));

  return Effect.gen(function* () {
    if (options.allowDestination !== undefined && !(yield* options.allowDestination(request.url))) {
      return yield* Effect.fail(fail("destination", transportMessages.destination()));
    }

    const client = HttpClient.withScope(yield* HttpClient.HttpClient);
    const response = yield* client.execute(request);

    if (response.status === 204) return { status: 204, body: null, retryAfterSeconds: undefined };

    if (response.status >= 300 && response.status < 400) {
      return yield* Effect.fail(fail("redirect", transportMessages.redirect()));
    }

    if (Number(response.headers["content-length"]) > maxBytes)
      return yield* Effect.fail(tooLarge());

    let size = 0;

    const text = yield* response.stream.pipe(
      Stream.tap((chunk) => {
        size += chunk.byteLength;

        return size > maxBytes ? Effect.fail(tooLarge()) : Effect.void;
      }),
      Stream.decodeText(),
      Stream.runFold(
        () => "",
        (body, chunk) => body + chunk,
      ),
    );

    const now = yield* Clock.currentTimeMillis;

    return {
      status: response.status,
      body: Result.getOrElse(decodeJson(text), () => null),
      retryAfterSeconds: retryAfter(response.headers["retry-after"], now),
    };
  }).pipe(
    Effect.scoped,
    Effect.catchTag("HttpClientError", () =>
      Effect.fail(fail("network", transportMessages.network())),
    ),
    Effect.timeoutOrElse({
      duration: options.timeoutMs ?? 20_000,
      orElse: () => Effect.fail(fail("timeout", transportMessages.timeout())),
    }),
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
    Effect.withTracerEnabled(false),
  );
};

const ErrorBody = Schema.Struct({
  error: Schema.Union([
    Schema.String,
    Schema.Struct({
      errors: Schema.optionalKey(
        Schema.Array(Schema.Struct({ reason: Schema.optionalKey(Schema.String) })),
      ),
    }),
  ]),
});

const decodeErrorBody = Schema.decodeUnknownResult(ErrorBody);

/** Read the OAuth error code or the Calendar API error reasons from a failed response. */
export function googleErrorReasons(body: Schema.Json): ReadonlyArray<string> {
  const decoded = decodeErrorBody(body);

  if (Result.isFailure(decoded)) return [];

  const { error } = decoded.success;

  if (Predicate.isString(error)) return [error];

  return (error.errors ?? []).flatMap(({ reason }) => (reason === undefined ? [] : [reason]));
}
