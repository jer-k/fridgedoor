import { Clock, Context, Effect, Layer, Result, Schema, Stream } from "effect";
import type { Redacted } from "effect";
import { FetchHttpClient, HttpClient, HttpClientError, HttpClientRequest, Url } from "effect/http";
import type { HttpMethod } from "effect/http";

/** Supplies authorization for CalDAV requests whose origin has already been checked. */
export class CalDavCredentials extends Context.Service<
  CalDavCredentials,
  {
    readonly authorize: (
      request: HttpClientRequest.HttpClientRequest,
    ) => Effect.Effect<HttpClientRequest.HttpClientRequest, CalDavError>;
  }
>()("@fridgedoor/calendar/CalDavCredentials") {
  /** Use an account name and a redacted Basic authentication password. */
  static layerBasic(username: string, password: Redacted.Redacted<string>) {
    return Layer.succeed(CalDavCredentials, {
      authorize: (request) =>
        Effect.succeed(HttpClientRequest.basicAuth(request, username, password)),
    });
  }
}

/** Safe diagnostic for a failed CalDAV operation. */
export class CalDavError extends Schema.TaggedError<
  CalDavError,
  { readonly brand: unique symbol }
>()("CalDavError", {
  kind: Schema.Literals([
    "url",
    "destination",
    "redirect",
    "network",
    "timeout",
    "tooLarge",
    "unauthorized",
    "rateLimited",
    "unavailable",
    "http",
    "response",
    "storage",
  ]),
  message: Schema.String,
  retryAfterSeconds: Schema.optionalKey(Schema.Finite),
}) {}

/** Request limits and an optional destination check run on each request and redirect. */
export interface CalDavOptions {
  readonly preset?: "icloud";
  readonly maxBytes?: number;
  readonly timeoutMs?: number;
  readonly allowDestination?: (url: string) => Effect.Effect<boolean>;
}

/** The HTTPS endpoint used by the iCloud preset. */
export const iCloudCalDavUrl = "https://caldav.icloud.com";

/** Normalize an HTTP(S) DAV URL without user info, a query, or a fragment. */
export function davUrl(address: string, base?: string) {
  const url = Result.getOrUndefined(Url.fromString(address, base));

  if (
    url === undefined ||
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username !== "" ||
    url.password !== "" ||
    url.search !== "" ||
    url.hash !== ""
  )
    return undefined;

  return url;
}

/** The validated address or a diagnostic that omits the submitted URL. */
export const normalizeCalDavUrl = (address: string) =>
  Effect.fromNullishOr(davUrl(address)?.href).pipe(
    Effect.mapError(
      () =>
        new CalDavError({
          kind: "url",
          message: "Expected an HTTP or HTTPS CalDAV URL without credentials, query, or fragment",
        }),
    ),
  );

const redirects = new Set([301, 302, 303, 307, 308]);

function retryAfter(value: string | undefined, now: number) {
  if (value === undefined) return undefined;

  if (/^\d+$/.test(value.trim())) {
    const seconds = Number(value.trim());

    return Number.isFinite(seconds) ? seconds : undefined;
  }

  const date = Date.parse(value);

  return Number.isNaN(date) ? undefined : Math.max(0, Math.ceil((date - now) / 1000));
}

const responseError = (status: number) =>
  new CalDavError({ kind: "http", message: `CalDAV server returned HTTP ${status}` });

/** Execute a bounded read-only DAV request without recording URLs or authorization in spans. */
export const requestDav = Effect.fn(
  function* (
    original: string,
    address: string,
    method: "PROPFIND" | "REPORT",
    depth: "0" | "1" | undefined,
    body: string,
    options: CalDavOptions,
    accepted: ReadonlyArray<number>,
  ) {
    const origin = davUrl(original);
    let url = davUrl(address);

    if (origin === undefined || url === undefined) {
      return yield* new CalDavError({ kind: "url", message: "Invalid CalDAV destination" });
    }

    const credentials = yield* CalDavCredentials;
    const client = HttpClient.withScope(yield* HttpClient.HttpClient);
    const maxBytes = options.maxBytes ?? 10 * 1024 * 1024;
    let downgraded = origin.protocol === "https:" && url.protocol === "http:";

    for (let hop = 0; hop <= 5; hop++) {
      if (options.allowDestination !== undefined && !(yield* options.allowDestination(url.href))) {
        return yield* new CalDavError({
          kind: "destination",
          message: "CalDAV destination is on a blocked network",
        });
      }

      const accept = "application/xml, text/xml";
      const headers = depth === undefined ? { accept } : { accept, depth };

      // SAFETY: Effect's transport forwards extension methods at runtime.
      const request = HttpClientRequest.make(method as HttpMethod.HttpMethod)(url.href, {
        headers,
      }).pipe(HttpClientRequest.bodyText(body, "application/xml; charset=utf-8"));

      const authorize =
        !downgraded &&
        (url.origin === origin.origin ||
          (options.preset === "icloud" &&
            origin.origin === iCloudCalDavUrl &&
            url.protocol === "https:" &&
            url.hostname.endsWith(".icloud.com")));

      const response = yield* Effect.gen(function* () {
        const outgoing = authorize ? yield* credentials.authorize(request) : request;
        const result = yield* client.execute(outgoing);
        const { status, headers } = result;

        if (redirects.has(status)) return { kind: "redirect", location: headers.location } as const;

        if (status === 401) {
          return yield* new CalDavError({
            kind: "unauthorized",
            message:
              options.preset === "icloud"
                ? "iCloud rejected the credentials. Use an Apple Account with two-factor authentication and an app-specific password."
                : "CalDAV server rejected the credentials",
          });
        }

        if (status === 429 || status === 503) {
          const seconds = retryAfter(headers["retry-after"], yield* Clock.currentTimeMillis);

          const details = {
            kind: status === 429 ? ("rateLimited" as const) : ("unavailable" as const),
            message: responseError(status).message,
          };

          return yield* new CalDavError(
            seconds === undefined ? details : { ...details, retryAfterSeconds: seconds },
          );
        }

        if (!accepted.includes(status)) return yield* responseError(status);

        const tooLarge = () =>
          new CalDavError({
            kind: "tooLarge",
            message: `CalDAV response exceeds the ${maxBytes}-byte limit`,
          });

        if (Number(headers["content-length"]) > maxBytes) return yield* tooLarge();

        let size = 0;

        const text = yield* result.stream.pipe(
          Stream.tap((chunk) => {
            size += chunk.byteLength;

            return size > maxBytes ? tooLarge() : Effect.void;
          }),
          Stream.decodeText(),
          Stream.runFold(
            () => "",
            (full, chunk) => full + chunk,
          ),
          Effect.catchTag("HttpClientError", (error) =>
            error.reason instanceof HttpClientError.EmptyBodyError
              ? Effect.succeed("")
              : Effect.fail(error),
          ),
        );

        return { kind: "response", status, text } as const;
      }).pipe(Effect.scoped);

      if (response.kind === "response") return { ...response, url: url.href };

      const next =
        response.location === undefined ? undefined : davUrl(response.location, url.href);

      if (next === undefined) break;

      downgraded ||= url.protocol === "https:" && next.protocol === "http:";
      url = next;
    }

    return yield* new CalDavError({
      kind: "redirect",
      message: "Invalid or excessive CalDAV redirects",
    });
  },
  (effect, _original, _address, _method, _depth, _body, options) =>
    effect.pipe(
      Effect.catchTag(
        "HttpClientError",
        () =>
          new CalDavError({
            kind: "network",
            message: "Could not reach or read the CalDAV server",
          }),
      ),
      Effect.timeoutOrElse({
        duration: options.timeoutMs ?? 20_000,
        orElse: () => new CalDavError({ kind: "timeout", message: "CalDAV request timed out" }),
      }),
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
      Effect.withTracerEnabled(false),
    ),
);
